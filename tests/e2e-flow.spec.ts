/**
 * End-to-end verification of the Phase 1 flow required by section 21.
 * The seed performed the flow; these tests assert the outcome each role
 * actually sees through RLS.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { as, attempt, switchTo, closePool } from './harness';
import { loadFixtures } from './seed';

const f = loadFixtures();
afterAll(closePool);

describe('onboarding', () => {
  it('founder sees both institutes as active with aggregate business figures only', async () => {
    const overview = await as(f.founder, async (c) => {
      const r = await c.query('select public.platform_overview() as o');
      return r.rows[0].o as Record<string, number>;
    });
    expect(overview.institutes_total).toBe(2);
    expect(overview.institutes_active).toBe(2);
    expect(overview.mrr_paise).toBe(79900 * 2);
    expect(overview.installation_revenue_paise).toBe(300000 * 2);
    expect(overview.expenses_paise).toBe(570000);
    expect(overview.operating_surplus_paise).toBe(overview.total_revenue_paise - 570000);
    // Counts, not records.
    expect(overview.students_total).toBe(6);
    expect(overview.teachers_total).toBe(2);
  });

  it('owner lands in exactly one authorised workspace', async () => {
    const rows = await as(f.a.owner, async (c) => {
      const r = await c.query('select * from public.my_memberships()');
      return r.rows;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].institute_id).toBe(f.a.instituteId);
    expect(rows[0].role).toBe('owner');
    expect(rows[0].institute_status).toBe('active');
  });

  it('an invitation is single-use: the owner token cannot be replayed', async () => {
    // The token itself is not recoverable (only its hash is stored), so
    // replay is tested at the invitation level in security.spec.ts.
    const used = await as(f.founder, async (c) => {
      const r = await c.query(
        `select count(*)::int as n from public.invitations
          where institute_id = $1 and role = 'owner' and accepted_at is not null`,
        [f.a.instituteId],
      );
      return r.rows[0].n as number;
    });
    expect(used).toBe(1);
  });
});

describe('teacher workflow', () => {
  it('teacher sees only their assigned batch and its students', async () => {
    const { batches, students } = await as(f.a.teacher, async (c) => {
      const b = await c.query('select id, name from public.batches order by name');
      const s = await c.query('select id, full_name from public.students order by roll_no');
      return { batches: b.rows, students: s.rows };
    });
    expect(batches).toHaveLength(1);
    expect(batches[0].id).toBe(f.a.batchId);
    expect(students).toHaveLength(4);
    expect(students.map((r) => r.full_name)).toContain('Aarav Joshi');
  });

  it('attendance is stored once per student per class session', async () => {
    const rows = await as(f.a.teacher, async (c) => {
      const r = await c.query(
        `select s.session_date, count(*)::int as marks
           from public.attendance_sessions s
           join public.attendance_records r on r.session_id = s.id
          where s.batch_id = $1
          group by s.session_date order by s.session_date`,
        [f.a.batchId],
      );
      return r.rows;
    });
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.marks).toBe(4);
  });

  it('a duplicate attendance session cannot be created for the same date and period', async () => {
    const r = await attempt(
      f.a.teacher,
      `insert into public.attendance_sessions (institute_id, batch_id, subject_id, session_date, period_no)
       values ($1,$2,$3, current_date - 1, 1)`,
      [f.a.instituteId, f.a.batchId, f.a.mathId],
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe('23505'); // unique_violation
  });

  it('marks above the paper maximum are rejected', async () => {
    const r = await attempt(
      f.a.teacher,
      `select public.save_marks($1::uuid, $2::jsonb, false)`,
      [f.a.draftMathPaperId, JSON.stringify([{ student_id: f.a.students[0].id, marks: 51, absent: false }])],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/outside the range/i);
  });

  it('the marks ceiling also holds against a direct INSERT (trigger, not just RPC)', async () => {
    const r = await attempt(
      f.a.teacher,
      `insert into public.examination_results
         (institute_id, examination_subject_id, student_id, marks_obtained, status)
       values ($1,$2,$3,999,'draft')`,
      [f.a.instituteId, f.a.draftMathPaperId, f.a.students[0].id],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/exceed the maximum/i);
  });

  it('teacher cannot finalise results without the exam.publish permission', async () => {
    const r = await attempt(
      f.a.teacher,
      `select public.save_marks($1::uuid, $2::jsonb, true)`,
      [f.a.draftMathPaperId, JSON.stringify([{ student_id: f.a.students[0].id, marks: 40, absent: false }])],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/drafts but not finalise/i);
  });

  it('a teacher granted exam.publish by the owner may then finalise', async () => {
    const result = await as(f.a.owner, async (c) => {
      await c.query(
        `select public.set_member_permissions($1::uuid,$2::uuid,'teacher'::app.institute_role,'{exam.publish}'::text[])`,
        [f.a.instituteId, f.a.teacher.id],
      );
      await switchTo(c, f.a.teacher);
      const r = await c.query(`select public.save_marks($1::uuid, $2::jsonb, true) as o`, [
        f.a.draftMathPaperId,
        JSON.stringify(f.a.students.map((s) => ({ student_id: s.id, marks: 30, absent: false }))),
      ]);
      return r.rows[0].o as { ok: boolean; status: string };
    });
    expect(result.ok).toBe(true);
    expect(result.status).toBe('final');
  });

  it('an incomplete examination cannot be published', async () => {
    const r = await attempt(f.a.owner, 'select public.publish_examination($1)', [f.a.draftExamId]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/cannot publish/i);
  });

  it('results of a published examination are frozen until reopened', async () => {
    const r = await attempt(
      f.a.owner,
      `select public.save_marks($1::uuid, $2::jsonb, true)`,
      [f.a.mathPaperId, JSON.stringify([{ student_id: f.a.students[0].id, marks: 49, absent: false }])],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not authorised|published/i);
  });
});

describe('ranking', () => {
  it('ranks are dense, so a tie shares a rank without skipping the next', async () => {
    const rows = await as(f.a.owner, async (c) => {
      const r = await c.query('select * from public.exam_batch_report($1)', [f.a.examId]);
      return r.rows as { full_name: string; total: string; rank: number; percentage: string }[];
    });
    const byName = Object.fromEntries(rows.map((r) => [r.full_name, r]));
    expect(Number(byName['Diya Patil'].total)).toBe(85);
    expect(byName['Diya Patil'].rank).toBe(1);
    // Aarav and Kabir both scored 80.
    expect(byName['Aarav Joshi'].rank).toBe(2);
    expect(byName['Kabir Rane'].rank).toBe(2);
    // Dense rank: the next distinct total is rank 3, not rank 4.
    expect(byName['Meera Shinde'].rank).toBe(3);
  });

  it('an absent paper counts as zero but still ranks the student', async () => {
    const rows = await as(f.a.owner, async (c) => {
      const r = await c.query('select * from public.exam_batch_report($1)', [f.a.examId]);
      return r.rows as { full_name: string; total: string; complete: boolean }[];
    });
    const meera = rows.find((r) => r.full_name === 'Meera Shinde')!;
    expect(Number(meera.total)).toBe(44);
    expect(meera.complete).toBe(true);
  });

  it('percentages are computed from the paper maximums', async () => {
    const report = await as(f.a.owner, async (c) => {
      const r = await c.query('select public.exam_student_report($1,$2) as o', [
        f.a.examId, f.a.students[1].id,
      ]);
      return r.rows[0].o as Record<string, unknown>;
    });
    expect(Number(report.max_total)).toBe(100);
    expect(Number(report.percentage)).toBe(85);
  });
});

describe('parent dashboard', () => {
  it('parent reads their own child’s published marks, rank and batch aggregates', async () => {
    const report = await as(f.a.parent, async (c) => {
      const r = await c.query('select public.exam_student_report($1,$2) as o', [
        f.a.examId, f.a.linkedStudentId,
      ]);
      return r.rows[0].o as Record<string, unknown>;
    });
    expect(report.published).toBe(true);
    expect(Number(report.total)).toBe(80);
    expect(report.rank).toBe(2);
    expect(report.batch_size).toBe(4);
    expect(Number(report.batch_average)).toBeCloseTo(72.25, 2);
    // Aggregates are present; individual rows of other children are not.
    expect(Object.keys(report)).not.toContain('students');
  });

  it('parent reads their own child’s attendance percentage', async () => {
    const summary = await as(f.a.parent, async (c) => {
      const r = await c.query(
        `select public.student_attendance_summary($1, current_date - 30, current_date) as o`,
        [f.a.linkedStudentId],
      );
      return r.rows[0].o as Record<string, number>;
    });
    expect(summary.present).toBe(2);
    expect(summary.absent).toBe(0);
    expect(Number(summary.percentage)).toBe(100);
  });

  it('parent sees exactly one child and one child’s records', async () => {
    const { students, attendance, results } = await as(f.a.parent, async (c) => {
      const s = await c.query('select id, full_name from public.students');
      const at = await c.query('select distinct student_id from public.attendance_records');
      const re = await c.query('select distinct student_id from public.examination_results');
      return { students: s.rows, attendance: at.rows, results: re.rows };
    });
    expect(students).toHaveLength(1);
    expect(students[0].id).toBe(f.a.linkedStudentId);
    expect(attendance).toHaveLength(1);
    expect(results).toHaveLength(1);
    expect(results[0].student_id).toBe(f.a.linkedStudentId);
  });

  it('parent sees their child’s fee invoice and receipt', async () => {
    const rows = await as(f.a.parent, async (c) => {
      const r = await c.query(
        `select i.invoice_no, i.status, i.amount_paise,
                coalesce(sum(p.amount_paise),0)::bigint as paid
           from public.fee_invoices i
           left join public.fee_payments p on p.invoice_id = i.id
          group by i.id, i.invoice_no, i.status, i.amount_paise`,
      );
      return r.rows as { status: string; amount_paise: string; paid: string }[];
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('partially_paid');
    expect(Number(rows[0].paid)).toBe(100000);
  });

  it('a reopened examination disappears from the parent’s view again', async () => {
    const seen = await as(f.a.owner, async (c) => {
      await c.query('select public.reopen_examination($1)', [f.a.examId]);
      await switchTo(c, f.a.parent);
      const exams = await c.query('select count(*)::int n from public.examinations');
      const results = await c.query('select count(*)::int n from public.examination_results');
      const report = await c.query('select public.exam_student_report($1,$2) as o', [
        f.a.examId, f.a.linkedStudentId,
      ]);
      return {
        exams: exams.rows[0].n as number,
        results: results.rows[0].n as number,
        published: (report.rows[0].o as { published: boolean }).published,
      };
    });
    expect(seen.exams).toBe(0);
    expect(seen.results).toBe(0);
    expect(seen.published).toBe(false);
  });

  it('the parent’s report shows only subjects, never a classmate’s row', async () => {
    const report = await as(f.a.parent, async (c) => {
      const r = await c.query('select public.exam_student_report($1,$2) as o', [
        f.a.examId, f.a.linkedStudentId,
      ]);
      return r.rows[0].o as { subjects: Array<Record<string, unknown>> };
    });
    expect(report.subjects).toHaveLength(2);
    expect(report.subjects.map((s) => s.subject).sort()).toEqual(['Mathematics', 'Science']);
  });
});

describe('owner dashboard', () => {
  it('institute overview reports this institute only', async () => {
    const o = await as(f.a.owner, async (c) => {
      const r = await c.query('select public.institute_overview($1) as o', [f.a.instituteId]);
      return r.rows[0].o as Record<string, number | string>;
    });
    expect(o.students_active).toBe(4);
    expect(o.teachers_active).toBe(1);
    expect(o.batches_active).toBe(1);
    expect(Number(o.fees_collected_month_paise)).toBe(100000);
    expect(Number(o.fees_pending_paise)).toBe(50000);
    expect(Number(o.attendance_pct_month)).toBeGreaterThan(80);
    expect(o.subscription_status).toBe('active');
  });

  it('owner can export their own institute data', async () => {
    const dump = await as(f.a.owner, async (c) => {
      const r = await c.query('select public.export_institute_data($1) as o', [f.a.instituteId]);
      return r.rows[0].o as Record<string, unknown[]>;
    });
    expect((dump.students as unknown[]).length).toBe(4);
    expect((dump.results as unknown[]).length).toBe(8);
  });
});

describe('archiving a student', () => {
  it('ends their batch enrolment, so they stop blocking examinations', async () => {
    const seen = await as(f.a.owner, async (c) => {
      const s = await c.query(
        `insert into public.students (institute_id, roll_no, full_name)
         values ($1,'A-950','Leaving Student') returning id`,
        [f.a.instituteId],
      );
      const studentId = s.rows[0].id as string;
      await c.query(
        `insert into public.student_enrolments (institute_id, student_id, batch_id) values ($1,$2,$3)`,
        [f.a.instituteId, studentId, f.a.batchId],
      );

      const before = await c.query(
        `select count(*)::int n from public.student_enrolments
          where student_id = $1 and is_active`,
        [studentId],
      );

      await c.query(`update public.students set status = 'archived' where id = $1`, [studentId]);

      const after = await c.query(
        `select count(*)::int n, max(left_on)::text as left_on
           from public.student_enrolments where student_id = $1 and is_active`,
        [studentId],
      );
      // Through the owner-facing wrapper: the ranking engine itself is
      // not executable by any end-user role.
      const roster = await c.query(
        `select count(*)::int n from public.exam_batch_report($1)`,
        [f.a.examId],
      );
      return {
        activeBefore: before.rows[0].n as number,
        activeAfter: after.rows[0].n as number,
        rosterSize: roster.rows[0].n as number,
      };
    });

    expect(seen.activeBefore).toBe(1);
    expect(seen.activeAfter).toBe(0);
    // The roster is back to the four seeded students: an archived child
    // no longer makes the examination un-publishable.
    expect(seen.rosterSize).toBe(4);
  });

  it('a restored student is not silently put back into their old batch', async () => {
    const enrolled = await as(f.a.owner, async (c) => {
      const s = await c.query(
        `insert into public.students (institute_id, roll_no, full_name)
         values ($1,'A-951','Returning Student') returning id`,
        [f.a.instituteId],
      );
      const studentId = s.rows[0].id as string;
      await c.query(
        `insert into public.student_enrolments (institute_id, student_id, batch_id) values ($1,$2,$3)`,
        [f.a.instituteId, studentId, f.a.batchId],
      );
      await c.query(`update public.students set status = 'archived' where id = $1`, [studentId]);
      await c.query(`update public.students set status = 'active' where id = $1`, [studentId]);
      const r = await c.query(
        `select count(*)::int n from public.student_enrolments where student_id = $1 and is_active`,
        [studentId],
      );
      return r.rows[0].n as number;
    });
    // Which batch a returning student joins is the institute's decision.
    expect(enrolled).toBe(0);
  });
});
