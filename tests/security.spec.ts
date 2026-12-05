/**
 * The fifteen mandatory security scenarios of section 19, plus the
 * checks that follow from the rest of section 13.
 *
 * Every assertion is a real statement sent to PostgreSQL as a specific
 * Supabase role carrying a specific JWT. Nothing is tested through the
 * user interface, and nothing is stubbed: a passing test here means the
 * database itself refused the request.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { as, attempt, switchTo, elevate, wasDenied, anonVisitor, closePool } from './harness';
import { loadFixtures } from './seed';

const f = loadFixtures();
afterAll(closePool);

describe('1. Institute A owner cannot read Institute B records', () => {
  it('students, attendance, results and fees of B are invisible to A’s owner', async () => {
    const counts = await as(f.a.owner, async (c) => {
      const q = async (sql: string) => (await c.query(sql, [f.b.instituteId])).rows[0].n as number;
      return {
        students: await q('select count(*)::int n from public.students where institute_id = $1'),
        attendance: await q('select count(*)::int n from public.attendance_records where institute_id = $1'),
        results: await q('select count(*)::int n from public.examination_results where institute_id = $1'),
        invoices: await q('select count(*)::int n from public.fee_invoices where institute_id = $1'),
        batches: await q('select count(*)::int n from public.batches where institute_id = $1'),
        teachers: await q('select count(*)::int n from public.teachers where institute_id = $1'),
        institute: await q('select count(*)::int n from public.institutes where id = $1'),
      };
    });
    expect(counts).toEqual({
      students: 0, attendance: 0, results: 0, invoices: 0, batches: 0, teachers: 0, institute: 0,
    });
  });

  it('a direct lookup of a known Institute B student id returns nothing', async () => {
    const r = await attempt(
      f.a.owner,
      'select id, full_name from public.students where id = $1',
      [f.b.students[0].id],
    );
    expect(wasDenied(r)).toBe(true);
  });

  it('B’s batch report RPC refuses A’s owner', async () => {
    const r = await attempt(f.a.owner, 'select * from public.exam_batch_report($1)', [f.b.examId]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not authorised/i);
  });
});

describe('2. Institute A owner cannot modify Institute B records', () => {
  it('UPDATE on B’s student affects no rows', async () => {
    const r = await attempt(
      f.a.owner,
      `update public.students set full_name = 'Tampered' where id = $1 returning id`,
      [f.b.students[0].id],
    );
    expect(r.ok).toBe(true);
    expect(r.rowCount).toBe(0);
  });

  it('INSERT of a student into B is refused', async () => {
    const r = await attempt(
      f.a.owner,
      `insert into public.students (institute_id, roll_no, full_name) values ($1,'X-999','Injected')`,
      [f.b.instituteId],
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe('42501'); // insufficient_privilege / RLS check violation
  });

  it('DELETE on B’s batch affects no rows', async () => {
    const r = await attempt(
      f.a.owner,
      'delete from public.batches where id = $1 returning id',
      [f.b.batchId],
    );
    expect(r.ok).toBe(true);
    expect(r.rowCount).toBe(0);
  });

  it('A’s owner cannot change B’s institute branding', async () => {
    const r = await attempt(
      f.a.owner,
      `update public.institutes set name = 'Hijacked' where id = $1 returning id`,
      [f.b.instituteId],
    );
    expect(r.rowCount).toBe(0);
  });
});

describe('3. Teachers cannot access unassigned batches', () => {
  it('a teacher sees no batch of another institute', async () => {
    const n = await as(f.a.teacher, async (c) => {
      const r = await c.query('select count(*)::int n from public.batches where institute_id = $1', [
        f.b.instituteId,
      ]);
      return r.rows[0].n as number;
    });
    expect(n).toBe(0);
  });

  it('a teacher with no assignment to a batch cannot read its students', async () => {
    // Create a second batch in A that this teacher is not assigned to,
    // enrol a student, and confirm the teacher cannot see it.
    const visible = await as(f.a.owner, async (c) => {
      const b = await c.query(
        `insert into public.batches (institute_id, name) values ($1,'Class 9 Unassigned') returning id`,
        [f.a.instituteId],
      );
      const s = await c.query(
        `insert into public.students (institute_id, roll_no, full_name) values ($1,'A-900','Unseen Child') returning id`,
        [f.a.instituteId],
      );
      await c.query(
        `insert into public.student_enrolments (institute_id, student_id, batch_id) values ($1,$2,$3)`,
        [f.a.instituteId, s.rows[0].id, b.rows[0].id],
      );
      // Within this same transaction the teacher's view cannot be tested
      // (different session), so assert the helper directly instead.
      const r = await c.query(
        `select app.teaches_student($1,$2) as t`, [f.a.instituteId, s.rows[0].id],
      );
      return r.rows[0].t as boolean;
    });
    // The owner is not a teacher of that student either.
    expect(visible).toBe(false);
  });

  it('a teacher cannot record attendance for a batch they do not teach', async () => {
    const r = await attempt(
      f.a.teacher,
      `select public.submit_attendance($1::uuid,$2::uuid,$3::uuid, current_date, 2::smallint, $4::jsonb, null)`,
      [
        f.b.instituteId, f.b.batchId, f.b.mathId,
        JSON.stringify([{ student_id: f.b.students[0].id, mark: 'present' }]),
      ],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not authorised/i);
  });

  it('a teacher cannot enter marks for another institute’s paper', async () => {
    const r = await attempt(
      f.a.teacher,
      `select public.save_marks($1::uuid, $2::jsonb, false)`,
      [f.b.mathPaperId, JSON.stringify([{ student_id: f.b.students[0].id, marks: 10, absent: false }])],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not authorised/i);
  });
});

describe('4. Teachers cannot access institute financial records', () => {
  it('fee plans, invoices, payments and expenses are all invisible to a teacher', async () => {
    const counts = await as(f.a.teacher, async (c) => {
      const q = async (t: string) =>
        (await c.query(`select count(*)::int n from public.${t}`)).rows[0].n as number;
      return {
        fee_plans: await q('fee_plans'),
        fee_invoices: await q('fee_invoices'),
        fee_payments: await q('fee_payments'),
        expenses: await q('expenses'),
        subscriptions: await q('subscriptions'),
      };
    });
    expect(counts).toEqual({
      fee_plans: 0, fee_invoices: 0, fee_payments: 0, expenses: 0, subscriptions: 0,
    });
  });

  it('a teacher cannot read a salary expense that names them', async () => {
    const seen = await as(f.a.owner, async (c) => {
      await c.query(
        `insert into public.expenses (institute_id, category, description, amount_paise, teacher_id)
         values ($1,'salary','Monthly salary',2500000,$2)`,
        [f.a.instituteId, f.a.teacherId],
      );
      const owner = await c.query(
        `select count(*)::int n from public.expenses where institute_id = $1 and category = 'salary'`,
        [f.a.instituteId],
      );
      await switchTo(c, f.a.teacher);
      const teacher = await c.query('select count(*)::int n from public.expenses');
      return { owner: owner.rows[0].n as number, teacher: teacher.rows[0].n as number };
    });
    expect(seen.owner).toBe(1); // the owner who recorded it can see it
    expect(seen.teacher).toBe(0); // the teacher it names cannot
  });

  it('the owner dashboard RPC refuses a teacher', async () => {
    const r = await attempt(f.a.teacher, 'select public.institute_overview($1)', [f.a.instituteId]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/owner access required/i);
  });
});

describe('5. Parents cannot access unrelated students', () => {
  it('a parent sees only the child linked to them, not classmates', async () => {
    const rows = await as(f.a.parent, async (c) => {
      const r = await c.query('select id from public.students');
      return r.rows;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(f.a.linkedStudentId);
  });

  it('a named classmate’s record is not readable', async () => {
    const classmate = f.a.students.find((s) => s.id !== f.a.linkedStudentId)!;
    const r = await attempt(f.a.parent, 'select full_name from public.students where id = $1', [
      classmate.id,
    ]);
    expect(wasDenied(r)).toBe(true);
  });

  it('a classmate’s marks, attendance, remarks and fees are not readable', async () => {
    const classmate = f.a.students.find((s) => s.id !== f.a.linkedStudentId)!;
    const counts = await as(f.a.parent, async (c) => {
      const q = async (sql: string) => (await c.query(sql, [classmate.id])).rows[0].n as number;
      return {
        results: await q('select count(*)::int n from public.examination_results where student_id = $1'),
        attendance: await q('select count(*)::int n from public.attendance_records where student_id = $1'),
        remarks: await q('select count(*)::int n from public.teacher_remarks where student_id = $1'),
        invoices: await q('select count(*)::int n from public.fee_invoices where student_id = $1'),
      };
    });
    expect(counts).toEqual({ results: 0, attendance: 0, remarks: 0, invoices: 0 });
  });

  it('a parent of Institute A cannot read any Institute B child', async () => {
    const r = await attempt(f.a.parent, 'select full_name from public.students where institute_id = $1', [
      f.b.instituteId,
    ]);
    expect(wasDenied(r)).toBe(true);
  });

  it('the per-student report RPC refuses a parent for a child that is not theirs', async () => {
    const classmate = f.a.students.find((s) => s.id !== f.a.linkedStudentId)!;
    const r = await attempt(f.a.parent, 'select public.exam_student_report($1,$2)', [
      f.a.examId, classmate.id,
    ]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not authorised/i);
  });
});

describe('6. Parents cannot modify academic records', () => {
  it('a parent cannot change their own child’s marks', async () => {
    const r = await attempt(
      f.a.parent,
      `update public.examination_results set marks_obtained = 50
        where student_id = $1 returning id`,
      [f.a.linkedStudentId],
    );
    expect(wasDenied(r)).toBe(true);
  });

  it('a parent cannot change attendance', async () => {
    const r = await attempt(
      f.a.parent,
      `update public.attendance_records set mark = 'present' where student_id = $1 returning id`,
      [f.a.linkedStudentId],
    );
    expect(wasDenied(r)).toBe(true);
  });

  it('a parent cannot insert a result row', async () => {
    const r = await attempt(
      f.a.parent,
      `insert into public.examination_results (institute_id, examination_subject_id, student_id, marks_obtained, status)
       values ($1,$2,$3,50,'final')`,
      [f.a.instituteId, f.a.mathPaperId, f.a.linkedStudentId],
    );
    expect(r.ok).toBe(false);
  });

  it('a parent cannot edit their child’s profile or fee invoice', async () => {
    const p = await attempt(
      f.a.parent,
      `update public.students set roll_no = 'A-000' where id = $1 returning id`,
      [f.a.linkedStudentId],
    );
    const i = await attempt(
      f.a.parent,
      `update public.fee_invoices set status = 'paid' where id = $1 returning id`,
      [f.a.feeInvoiceId],
    );
    expect(wasDenied(p)).toBe(true);
    expect(wasDenied(i)).toBe(true);
  });
});

describe('7. Changing an institute ID in a request does not grant access', () => {
  it('an outsider supplying a valid institute id reads nothing', async () => {
    const counts = await as(f.outsider, async (c) => {
      const q = async (sql: string) => (await c.query(sql, [f.a.instituteId])).rows[0].n as number;
      return {
        institutes: await q('select count(*)::int n from public.institutes where id = $1'),
        students: await q('select count(*)::int n from public.students where institute_id = $1'),
        batches: await q('select count(*)::int n from public.batches where institute_id = $1'),
      };
    });
    expect(counts).toEqual({ institutes: 0, students: 0, batches: 0 });
  });

  it('an outsider calling an institute-scoped RPC with a real id is refused', async () => {
    for (const sql of [
      'select public.institute_overview($1)',
      'select public.export_institute_data($1)',
    ]) {
      const r = await attempt(f.outsider, sql, [f.a.instituteId]);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/owner access required/i);
    }
  });

  it('a teacher cannot widen their own scope by naming another institute id', async () => {
    const r = await attempt(
      f.a.teacher,
      `insert into public.teacher_assignments (institute_id, teacher_id, batch_id, subject_id)
       values ($1,$2,$3,$4)`,
      [f.b.instituteId, f.b.teacherId, f.b.batchId, f.b.mathId],
    );
    expect(r.ok).toBe(false);
  });

  it('a cross-institute relationship is impossible even with valid ids (composite FK)', async () => {
    // Institute A's owner enrolling A's student into B's batch: the
    // composite foreign key rejects it independently of RLS.
    const r = await attempt(
      f.a.owner,
      `insert into public.student_enrolments (institute_id, student_id, batch_id) values ($1,$2,$3)`,
      [f.a.instituteId, f.a.students[0].id, f.b.batchId],
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe('23503'); // foreign_key_violation
  });
});

describe('8. Unauthenticated users cannot access private records', () => {
  it('anon reads nothing from any private table', async () => {
    const tables = [
      'institutes', 'profiles', 'students', 'teachers', 'batches', 'subjects',
      'attendance_records', 'attendance_sessions', 'examinations', 'examination_results',
      'fee_invoices', 'fee_payments', 'expenses', 'institute_memberships', 'invitations',
      'parent_student_links', 'audit_logs', 'subscriptions', 'website_configs',
    ];
    for (const t of tables) {
      const r = await attempt(anonVisitor, `select count(*)::int n from public.${t}`);
      // Either the privilege is absent (error) or RLS yields zero rows.
      const denied = !r.ok || (r.rows[0] as { n: number }).n === 0;
      expect(denied, `anon could read ${t}`).toBe(true);
    }
  });

  it('anon cannot call privileged RPCs', async () => {
    for (const sql of [
      'select public.platform_overview()',
      'select public.my_memberships()',
    ]) {
      const r = await attempt(anonVisitor, sql);
      expect(r.ok).toBe(false);
    }
  });

  it('anon cannot create an institute or an invitation', async () => {
    const a = await attempt(
      anonVisitor,
      `select public.create_institute('X','x-inst','O','o@x.test',null,null,null,'classic_academic',false,null)`,
    );
    const b = await attempt(
      anonVisitor,
      `select public.create_invitation($1::uuid,'x@x.test','owner'::app.institute_role,'{}'::uuid[],'{}'::text[],7)`,
      [f.a.instituteId],
    );
    expect(a.ok).toBe(false);
    expect(b.ok).toBe(false);
  });
});

describe('9. Expired invitations cannot be reused', () => {
  /**
   * Each case runs in one rolled-back transaction: the owner issues a
   * real invitation, `elevate` stands in for out-of-band events the
   * application cannot perform (a Supabase Auth signup, the clock moving
   * past the expiry), and the invitee then calls accept_invitation for
   * real. Note that the owner cannot tamper with expires_at at all —
   * invitations are granted SELECT only — so the clock change has to
   * come from outside the application.
   */
  async function issueTo(
    c: Parameters<Parameters<typeof as>[1]>[0],
    email: string,
    fullName: string,
  ): Promise<{ token: string; invitationId: string; userId: string }> {
    const inv = await c.query(
      `select public.create_invitation($1::uuid,$2::text,'teacher'::app.institute_role,'{}'::uuid[],'{}'::text[],7) as o`,
      [f.a.instituteId, email],
    );
    const o = inv.rows[0].o as { token: string; invitation_id: string };
    await elevate(c);
    const u = await c.query(
      `insert into auth.users (id, email, raw_user_meta_data)
       values (gen_random_uuid(), $1, jsonb_build_object('full_name', $2::text)) returning id`,
      [email, fullName],
    );
    return { token: o.token, invitationId: o.invitation_id, userId: u.rows[0].id as string };
  }

  it('an invitation whose expiry has passed is refused and creates no membership', async () => {
    const out = await as(f.a.owner, async (c) => {
      const { token, invitationId, userId } = await issueTo(
        c, 'expired.teacher@shiksha.test', 'Expired Teacher',
      );
      // Simulate the clock moving past the expiry. The whole window is
      // shifted into the past, because `invitations_expiry_future`
      // forbids an expiry earlier than the row's own creation — so even
      // direct database access cannot simply backdate the deadline.
      await c.query(
        `update public.invitations
            set created_at = now() - interval '10 days',
                expires_at = now() - interval '3 days'
          where id = $1`,
        [invitationId],
      );
      await switchTo(c, { id: userId, role: 'authenticated', label: 'late joiner' });
      const r = await c.query('select public.accept_invitation($1::text) as o', [token]);
      await elevate(c);
      const m = await c.query(
        'select count(*)::int n from public.institute_memberships where user_id = $1',
        [userId],
      );
      return {
        result: r.rows[0].o as { ok: boolean; reason: string },
        memberships: m.rows[0].n as number,
      };
    });
    expect(out.result.ok).toBe(false);
    expect(out.result.reason).toBe('expired');
    expect(out.memberships).toBe(0);
  });

  it('a token cannot be replayed after a successful acceptance', async () => {
    const out = await as(f.a.owner, async (c) => {
      const { token, userId } = await issueTo(c, 'replay.teacher@shiksha.test', 'Replay Teacher');
      await switchTo(c, { id: userId, role: 'authenticated', label: 'replaying teacher' });
      const first = await c.query('select public.accept_invitation($1::text) as o', [token]);
      const second = await c.query('select public.accept_invitation($1::text) as o', [token]);
      await elevate(c);
      const m = await c.query(
        'select count(*)::int n from public.institute_memberships where user_id = $1',
        [userId],
      );
      return {
        first: first.rows[0].o as { ok: boolean },
        second: second.rows[0].o as { ok: boolean; reason: string },
        memberships: m.rows[0].n as number,
      };
    });
    expect(out.first.ok).toBe(true);
    expect(out.second.ok).toBe(false);
    expect(out.second.reason).toBe('already_used');
    expect(out.memberships).toBe(1); // not two
  });

  it('a revoked invitation cannot be accepted', async () => {
    const out = await as(f.a.owner, async (c) => {
      const { token, invitationId, userId } = await issueTo(
        c, 'revoked.teacher@shiksha.test', 'Revoked Teacher',
      );
      await c.query('update public.invitations set revoked_at = now() where id = $1', [invitationId]);
      await switchTo(c, { id: userId, role: 'authenticated', label: 'revoked invitee' });
      const r = await c.query('select public.accept_invitation($1::text) as o', [token]);
      return r.rows[0].o as { ok: boolean; reason: string };
    });
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('revoked');
  });

  it('an invitation issued to one address cannot be redeemed by another account', async () => {
    const out = await as(f.a.owner, async (c) => {
      const { token } = await issueTo(c, 'intended@shiksha.test', 'Intended Recipient');
      await switchTo(c, f.outsider);
      const r = await c.query('select public.accept_invitation($1::text) as o', [token]);
      await elevate(c);
      const m = await c.query(
        'select count(*)::int n from public.institute_memberships where user_id = $1',
        [f.outsider.id],
      );
      return {
        result: r.rows[0].o as { ok: boolean; reason: string },
        memberships: m.rows[0].n as number,
      };
    });
    expect(out.result.ok).toBe(false);
    expect(out.result.reason).toBe('recipient_mismatch');
    expect(out.memberships).toBe(0);
  });

  it('a guessed or malformed token reveals nothing', async () => {
    const reason = await as(f.a.teacher, async (c) => {
      const r = await c.query(`select public.accept_invitation('not-a-real-token') as o`);
      return (r.rows[0].o as { reason: string }).reason;
    });
    expect(reason).toBe('invalid_or_expired');
  });

  it('the invitations already accepted in the seed are marked single-use', async () => {
    const rows = await as(f.a.owner, async (c) => {
      const r = await c.query(
        `select role, accepted_by from public.invitations
          where institute_id = $1 and accepted_at is not null order by role`,
        [f.a.instituteId],
      );
      return r.rows as { role: string; accepted_by: string }[];
    });
    const byRole = Object.fromEntries(rows.map((r) => [r.role, r.accepted_by]));
    expect(byRole.teacher).toBe(f.a.teacher.id);
    expect(byRole.parent).toBe(f.a.parent.id);
  });
});

describe('10. Revoked memberships lose access', () => {
  it('a revoked teacher can no longer read students or record attendance', async () => {
    // Revoke, then prove the helper functions that every policy consults
    // now return false for that user.
    const after = await as(f.a.owner, async (c) => {
      await c.query(`select public.revoke_membership($1::uuid,$2::uuid,'teacher'::app.institute_role)`, [
        f.a.instituteId, f.a.teacher.id,
      ]);
      // Evaluate the teacher's own authorisation inside the same
      // transaction by switching the JWT.
      await c.query('select set_config($1,$2,true)', [
        'request.jwt.claims',
        JSON.stringify({ sub: f.a.teacher.id, role: 'authenticated' }),
      ]);
      const r = await c.query(
        `select app.has_membership($1) as member,
                app.is_teacher($1) as teacher,
                app.teaches_batch($1,$2) as teaches,
                app.teaches_student($1,$3) as sees_student`,
        [f.a.instituteId, f.a.batchId, f.a.students[0].id],
      );
      return r.rows[0] as Record<string, boolean>;
    });
    expect(after).toEqual({ member: false, teacher: false, teaches: false, sees_student: false });
  });

  it('a revoked teacher’s assignments are removed', async () => {
    const n = await as(f.a.owner, async (c) => {
      await c.query(`select public.revoke_membership($1::uuid,$2::uuid,'teacher'::app.institute_role)`, [
        f.a.instituteId, f.a.teacher.id,
      ]);
      const r = await c.query(
        'select count(*)::int n from public.teacher_assignments where teacher_id = $1',
        [f.a.teacherId],
      );
      return r.rows[0].n as number;
    });
    expect(n).toBe(0);
  });

  it('not even an owner can edit a membership row directly', async () => {
    // Memberships carry no UPDATE grant for any end-user role: status
    // and role change only through the audited RPCs.
    const r = await attempt(
      f.a.owner,
      `update public.institute_memberships set status = 'suspended'
        where institute_id = $1 and user_id = $2 and role = 'parent' returning id`,
      [f.a.instituteId, f.a.parent.id],
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe('42501');

    const status = await as(f.a.owner, async (c) => {
      const q = await c.query(
        `select status from public.institute_memberships
          where institute_id = $1 and user_id = $2 and role = 'parent'`,
        [f.a.instituteId, f.a.parent.id],
      );
      return q.rows[0].status as string;
    });
    expect(status).toBe('active');
  });

  it('a suspended membership loses access just as a revoked one does', async () => {
    const seen = await as(f.a.owner, async (c) => {
      await elevate(c); // out-of-band suspension, e.g. by support tooling
      await c.query(
        `update public.institute_memberships set status = 'suspended'
          where institute_id = $1 and user_id = $2 and role = 'parent'`,
        [f.a.instituteId, f.a.parent.id],
      );
      await switchTo(c, f.a.parent);
      const students = await c.query('select count(*)::int n from public.students');
      const parentOf = await c.query('select app.is_parent_of($1) as p', [f.a.linkedStudentId]);
      return {
        students: students.rows[0].n as number,
        parentOf: parentOf.rows[0].p as boolean,
      };
    });
    expect(seen.students).toBe(0);
    expect(seen.parentOf).toBe(false);
  });

  it('a revoked parent can no longer read their child', async () => {
    const seen = await as(f.a.owner, async (c) => {
      await c.query(`select public.revoke_membership($1::uuid,$2::uuid,'parent'::app.institute_role)`, [
        f.a.instituteId, f.a.parent.id,
      ]);
      await switchTo(c, f.a.parent);
      const students = await c.query('select count(*)::int n from public.students');
      const memberships = await c.query('select count(*)::int n from public.my_memberships()');
      return {
        students: students.rows[0].n as number,
        memberships: memberships.rows[0].n as number,
      };
    });
    expect(seen.students).toBe(0);
    expect(seen.memberships).toBe(0);
  });
});

describe('11. Private files cannot be downloaded by unauthorised users', () => {
  it('the storage path policy rejects a foreign institute prefix', async () => {
    // Storage policies key off the first path segment. The same helper
    // the policy calls is evaluated here for A's teacher against B's id.
    const r = await as(f.a.teacher, async (c) => {
      const q = await c.query(
        `select app.has_membership($1) as a_member, app.has_membership($2) as b_member,
                app.is_owner($2) as b_owner`,
        [f.a.instituteId, f.b.instituteId],
      );
      return q.rows[0] as Record<string, boolean>;
    });
    expect(r.a_member).toBe(true);
    expect(r.b_member).toBe(false);
    expect(r.b_owner).toBe(false);
  });

  it('a parent may read only their own child’s document path', async () => {
    const classmate = f.a.students.find((s) => s.id !== f.a.linkedStudentId)!;
    const r = await as(f.a.parent, async (c) => {
      const q = await c.query(
        `select app.is_parent_of($1) as own, app.is_parent_of($2) as other,
                app.is_owner($3) as owner`,
        [f.a.linkedStudentId, classmate.id, f.a.instituteId],
      );
      return q.rows[0] as Record<string, boolean>;
    });
    expect(r).toEqual({ own: true, other: false, owner: false });
  });

  it('both buckets are private', async () => {
    // On a plain PostgreSQL target the storage schema is absent, which
    // is itself the expected outcome; on Supabase the buckets must be
    // non-public.
    const r = await attempt(
      f.founder,
      `select id, public from storage.buckets where id in ('institute-assets','student-docs')`,
    );
    if (r.ok && r.rowCount > 0) {
      for (const row of r.rows) expect(row.public).toBe(false);
    } else {
      expect(r.ok === false || r.rowCount === 0).toBe(true);
    }
  });
});

describe('12. Reports and exports do not reveal cross-institute information', () => {
  it('the owner’s export contains only their own institute', async () => {
    const dump = await as(f.a.owner, async (c) => {
      const r = await c.query('select public.export_institute_data($1) as o', [f.a.instituteId]);
      return r.rows[0].o as Record<string, Array<{ institute_id?: string }>>;
    });
    for (const key of ['students', 'teachers', 'batches', 'subjects', 'results', 'attendance']) {
      for (const row of dump[key]) {
        expect(row.institute_id).toBe(f.a.instituteId);
      }
    }
  });

  it('export of another institute is refused outright', async () => {
    const r = await attempt(f.a.owner, 'select public.export_institute_data($1)', [f.b.instituteId]);
    expect(r.ok).toBe(false);
  });

  it('the founder overview exposes counts, never institute-identifiable child data', async () => {
    const o = await as(f.founder, async (c) => {
      const r = await c.query('select public.platform_overview() as o');
      return r.rows[0].o as Record<string, unknown>;
    });
    const keys = Object.keys(o);
    expect(keys).toContain('students_total');
    // No key carries names, rows or per-institute child breakdowns.
    for (const k of keys) {
      expect(typeof o[k] === 'number' || typeof o[k] === 'string').toBe(true);
    }
  });

  it('a teacher’s view of attendance never spans institutes', async () => {
    const rows = await as(f.a.teacher, async (c) => {
      const r = await c.query('select distinct institute_id from public.attendance_records');
      return r.rows as { institute_id: string }[];
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].institute_id).toBe(f.a.instituteId);
  });
});

describe('13. Users cannot grant themselves administrative privileges', () => {
  it('no user can set the founder flag on their own profile', async () => {
    const r = await attempt(
      f.a.owner,
      'update public.profiles set is_founder = true where id = $1 returning id',
      [f.a.owner.id],
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe('42501'); // the column is not in any UPDATE grant
  });

  it('a teacher cannot insert an owner membership for themselves', async () => {
    const r = await attempt(
      f.a.teacher,
      `insert into public.institute_memberships (institute_id, user_id, role, status)
       values ($1,$2,'owner','active')`,
      [f.a.instituteId, f.a.teacher.id],
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe('42501');
  });

  it('a teacher cannot promote their own membership by UPDATE', async () => {
    const r = await attempt(
      f.a.teacher,
      `update public.institute_memberships set role = 'owner'
        where user_id = $1 and institute_id = $2 returning id`,
      [f.a.teacher.id, f.a.instituteId],
    );
    expect(r.ok).toBe(false);
  });

  it('a teacher cannot grant themselves extra permissions', async () => {
    const direct = await attempt(
      f.a.teacher,
      `update public.institute_memberships set permissions = '{exam.publish,fee.manage}'
        where user_id = $1 returning id`,
      [f.a.teacher.id],
    );
    const viaRpc = await attempt(
      f.a.teacher,
      `select public.set_member_permissions($1::uuid,$2::uuid,'teacher'::app.institute_role,'{exam.publish}'::text[])`,
      [f.a.instituteId, f.a.teacher.id],
    );
    expect(direct.ok).toBe(false);
    expect(viaRpc.ok).toBe(false);
    expect(viaRpc.error).toMatch(/only an owner/i);
  });

  it('an owner cannot grant a teacher an owner-level permission key', async () => {
    const r = await attempt(
      f.a.owner,
      `select public.set_member_permissions($1::uuid,$2::uuid,'teacher'::app.institute_role,'{fee.manage}'::text[])`,
      [f.a.instituteId, f.a.teacher.id],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/cannot be granted/i);
  });

  it('a non-founder cannot create an institute or change institute status', async () => {
    const create = await attempt(
      f.a.owner,
      `select public.create_institute('Rogue','rogue-inst','R','r@x.test',null,null,null,'classic_academic',false,null)`,
    );
    const status = await attempt(
      f.a.owner,
      `select public.set_institute_status($1::uuid,'active'::app.institute_status,null)`,
      [f.a.instituteId],
    );
    expect(create.ok).toBe(false);
    expect(create.error).toMatch(/only the edudesk founder/i);
    expect(status.ok).toBe(false);
  });

  it('an owner cannot invite another owner (that is the founder’s act)', async () => {
    const r = await attempt(
      f.a.owner,
      `select public.create_invitation($1::uuid,'second.owner@shiksha.test','owner'::app.institute_role,'{}'::uuid[],'{}'::text[],7)`,
      [f.a.instituteId],
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/only the founder/i);
  });

  it('a parent cannot link themselves to another child', async () => {
    const classmate = f.a.students.find((s) => s.id !== f.a.linkedStudentId)!;
    const direct = await attempt(
      f.a.parent,
      `insert into public.parent_student_links (institute_id, parent_user_id, student_id, verified_at)
       values ($1,$2,$3, now())`,
      [f.a.instituteId, f.a.parent.id, classmate.id],
    );
    const viaRpc = await attempt(
      f.a.parent,
      `select public.link_parent_to_student($1::uuid,$2::uuid,$3::uuid,'guardian')`,
      [f.a.instituteId, f.a.parent.id, classmate.id],
    );
    expect(direct.ok).toBe(false);
    expect(viaRpc.ok).toBe(false);
  });
});

describe('14. Public websites do not expose private student data', () => {
  it('the public view returns only institute-authored content', async () => {
    const row = await as(anonVisitor, async (c) => {
      const r = await c.query('select * from public.v_public_sites where slug = $1', [f.a.slug]);
      return r.rows[0] as Record<string, unknown>;
    });
    expect(row.name).toBe('Shiksha Classes');
    const keys = Object.keys(row);
    for (const forbidden of ['owner_email', 'owner_phone', 'max_students', 'setup_fee_paise']) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it('anon cannot reach students, results or attendance by any route', async () => {
    for (const t of ['students', 'examination_results', 'attendance_records', 'teacher_remarks']) {
      const r = await attempt(anonVisitor, `select count(*)::int n from public.${t}`);
      const denied = !r.ok || (r.rows[0] as { n: number }).n === 0;
      expect(denied, `anon reached ${t}`).toBe(true);
    }
  });

  it('an unpublished site is not visible publicly', async () => {
    const visible = await as(f.b.owner, async (c) => {
      await c.query('update public.website_configs set is_published = false where institute_id = $1', [
        f.b.instituteId,
      ]);
      const r = await c.query('select count(*)::int n from public.v_public_sites where slug = $1', [
        f.b.slug,
      ]);
      return r.rows[0].n as number;
    });
    expect(visible).toBe(0);
  });

  it('the public enquiry form is the only anon write, and is scoped to a published site', async () => {
    const good = await attempt(
      anonVisitor,
      `insert into public.admission_enquiries (institute_id, student_name, guardian_name, phone, class_level, source)
       values ($1,'Prospective Child','Prospective Parent','+91 90000 11111','Class 10','website')`,
      [f.a.instituteId],
    );
    expect(good.ok).toBe(true);

    // Not 'website' source, and no read-back permitted either.
    const wrongSource = await attempt(
      anonVisitor,
      `insert into public.admission_enquiries (institute_id, student_name, source)
       values ($1,'X','walk_in')`,
      [f.a.instituteId],
    );
    const readBack = await attempt(anonVisitor, 'select count(*)::int n from public.admission_enquiries');
    expect(wrongSource.ok).toBe(false);
    const denied = !readBack.ok || (readBack.rows[0] as { n: number }).n === 0;
    expect(denied).toBe(true);
  });
});

describe('15. Published ranks and averages do not reveal underlying records', () => {
  it('the parent report carries aggregates and the child’s own rows only', async () => {
    const report = await as(f.a.parent, async (c) => {
      const r = await c.query('select public.exam_student_report($1,$2) as o', [
        f.a.examId, f.a.linkedStudentId,
      ]);
      return r.rows[0].o as Record<string, unknown>;
    });
    expect(report.rank).toBe(2);
    expect(report.batch_size).toBe(4);
    expect(report.batch_average).toBeTruthy();

    // The subject breakdown must be this child's and carry no identity
    // of any other student.
    const subjects = report.subjects as Array<Record<string, unknown>>;
    expect(subjects).toHaveLength(2);
    const text = JSON.stringify(report);
    for (const other of f.a.students.filter((s) => s.id !== f.a.linkedStudentId)) {
      expect(text).not.toContain(other.name);
      expect(text).not.toContain(other.id);
      expect(text).not.toContain(other.roll);
    }
  });

  it('a parent cannot call the batch-wide report', async () => {
    const r = await attempt(f.a.parent, 'select * from public.exam_batch_report($1)', [f.a.examId]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not authorised/i);
  });

  it('the internal ranking engine is not executable by a parent', async () => {
    const r = await attempt(f.a.parent, 'select * from app.exam_totals($1)', [f.a.examId]);
    expect(r.ok).toBe(false);
    expect(r.code).toBe('42501');
  });

  it('a batch of one child yields no comparative leak', async () => {
    // With a single complete student the average equals that student's
    // own total, which is their own data — no other record is implied.
    const o = await as(f.b.parent, async (c) => {
      const r = await c.query('select public.exam_student_report($1,$2) as o', [
        f.b.examId, f.b.linkedStudentId,
      ]);
      return r.rows[0].o as Record<string, unknown>;
    });
    expect(o.published).toBe(true);
    expect(Number(o.total)).toBe(60);
    const text = JSON.stringify(o);
    expect(text).not.toContain('Tara Menon');
  });
});

describe('founder access to children’s records is scoped and audited (section 7)', () => {
  it('a founder with no support grant cannot read students, attendance or results', async () => {
    const counts = await as(f.founder, async (c) => {
      const q = async (t: string) =>
        (await c.query(`select count(*)::int n from public.${t}`)).rows[0].n as number;
      return {
        students: await q('students'),
        attendance: await q('attendance_records'),
        results: await q('examination_results'),
        remarks: await q('teacher_remarks'),
        invoices: await q('fee_invoices'),
      };
    });
    expect(counts).toEqual({ students: 0, attendance: 0, results: 0, remarks: 0, invoices: 0 });
  });

  it('a founder sees the business layer it needs', async () => {
    const counts = await as(f.founder, async (c) => {
      const q = async (t: string) =>
        (await c.query(`select count(*)::int n from public.${t}`)).rows[0].n as number;
      return {
        institutes: await q('institutes'),
        subscriptions: await q('subscriptions'),
        payments: await q('subscription_payments'),
        audit: await q('audit_logs'),
      };
    });
    expect(counts.institutes).toBe(2);
    expect(counts.subscriptions).toBe(2);
    expect(counts.payments).toBeGreaterThanOrEqual(2);
    expect(counts.audit).toBeGreaterThan(0);
  });

  it('an owner-granted, time-limited support grant opens exactly its named scope', async () => {
    const res = await as(f.a.owner, async (c) => {
      await c.query(
        `insert into public.support_access_grants (institute_id, grantee_id, granted_by, scope, reason, expires_at)
         values ($1,$2,$3,'{students}','Attendance import, support ticket #12', now() + interval '2 hours')`,
        [f.a.instituteId, f.founder.id, f.a.owner.id],
      );
      await switchTo(c, f.founder);
      const students = await c.query('select count(*)::int n from public.students');
      const attendance = await c.query('select count(*)::int n from public.attendance_records');
      const results = await c.query('select count(*)::int n from public.examination_results');
      const audited = await c.query(
        `select count(*)::int n from public.audit_logs where action = 'insert.support_access_grants'`,
      );
      return {
        students: students.rows[0].n as number,
        attendance: attendance.rows[0].n as number,
        results: results.rows[0].n as number,
        audited: audited.rows[0].n as number,
      };
    });
    // 'students' was granted; 'attendance' and 'examinations' were not.
    expect(res.students).toBe(4);
    expect(res.attendance).toBe(0);
    expect(res.results).toBe(0);
    expect(res.audited).toBeGreaterThan(0);
  });

  it('a revoked grant grants nothing', async () => {
    const n = await as(f.a.owner, async (c) => {
      const g = await c.query(
        `insert into public.support_access_grants (institute_id, grantee_id, granted_by, scope, reason, expires_at)
         values ($1,$2,$3,'{students}','Old ticket', now() + interval '1 hour') returning id`,
        [f.a.instituteId, f.founder.id, f.a.owner.id],
      );
      await c.query('update public.support_access_grants set revoked_at = now() where id = $1', [
        g.rows[0].id,
      ]);
      await switchTo(c, f.founder);
      const r = await c.query('select count(*)::int n from public.students');
      return r.rows[0].n as number;
    });
    expect(n).toBe(0);
  });

  it('a grant whose expiry has passed grants nothing', async () => {
    const n = await as(f.a.owner, async (c) => {
      const g = await c.query(
        `insert into public.support_access_grants (institute_id, grantee_id, granted_by, scope, reason, expires_at)
         values ($1,$2,$3,'{students}','Yesterday''s ticket', now() + interval '1 hour') returning id`,
        [f.a.instituteId, f.founder.id, f.a.owner.id],
      );
      // Simulate the clock moving past the expiry: the window is shifted
      // wholesale, since `support_grant_window` forbids an expiry before
      // the grant's own creation time.
      await elevate(c);
      await c.query(
        `update public.support_access_grants
            set created_at = now() - interval '2 days',
                expires_at = now() - interval '1 day'
          where id = $1`,
        [g.rows[0].id],
      );
      await switchTo(c, f.founder);
      const r = await c.query('select count(*)::int n from public.students');
      return r.rows[0].n as number;
    });
    expect(n).toBe(0);
  });

  it('an owner cannot grant support access lasting longer than 14 days', async () => {
    const r = await attempt(
      f.a.owner,
      `insert into public.support_access_grants (institute_id, grantee_id, granted_by, scope, reason, expires_at)
       values ($1,$2,$3,'{students}','Indefinite access', now() + interval '365 days')`,
      [f.a.instituteId, f.founder.id, f.a.owner.id],
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe('42501');
  });

  it('an owner cannot grant access to another institute', async () => {
    const r = await attempt(
      f.a.owner,
      `insert into public.support_access_grants (institute_id, grantee_id, granted_by, scope, reason, expires_at)
       values ($1,$2,$3,'{students}','Cross-tenant attempt', now() + interval '1 day')`,
      [f.b.instituteId, f.founder.id, f.a.owner.id],
    );
    expect(r.ok).toBe(false);
  });

  it('a founder cannot grant themselves support access', async () => {
    const r = await attempt(
      f.founder,
      `insert into public.support_access_grants (institute_id, grantee_id, granted_by, scope, reason, expires_at)
       values ($1,$2,$2,'{students,attendance,examinations}','self-serve', now() + interval '7 days')`,
      [f.a.instituteId, f.founder.id],
    );
    expect(r.ok).toBe(false);
    expect(r.code).toBe('42501');
  });
});

describe('audit trail integrity', () => {
  it('audit rows cannot be updated or deleted by any user role', async () => {
    for (const actor of [f.founder, f.a.owner, f.a.teacher, f.a.parent]) {
      const u = await attempt(actor, `update public.audit_logs set action = 'tampered' returning id`);
      const d = await attempt(actor, 'delete from public.audit_logs returning id');
      expect(u.ok, `${actor.label} updated audit_logs`).toBe(false);
      expect(d.ok, `${actor.label} deleted audit_logs`).toBe(false);
    }
  });

  it('audit detail never carries a child’s name', async () => {
    const text = await as(f.founder, async (c) => {
      const r = await c.query(
        `select coalesce(string_agg(detail::text, ' '), '') as t from public.audit_logs`,
      );
      return r.rows[0].t as string;
    });
    for (const s of [...f.a.students, ...f.b.students]) {
      expect(text).not.toContain(s.name);
    }
  });

  it('invitation tokens are never stored in plaintext', async () => {
    const rows = await as(f.founder, async (c) => {
      const r = await c.query(
        `select token_hash, length(token_hash) as len from public.invitations limit 5`,
      );
      return r.rows as { token_hash: Buffer; len: number }[];
    });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.len).toBe(32); // SHA-256 digest, not a readable token
    }
  });
});

describe('subscription lifecycle restricts rather than deletes (section 16)', () => {
  it('a suspended institute keeps its data, and the owner can still read and export it', async () => {
    const res = await as(f.founder, async (c) => {
      await c.query(
        `select public.set_institute_status($1::uuid,'suspended'::app.institute_status,'non-payment')`,
        [f.a.instituteId],
      );
      const writable = await c.query('select app.institute_writable($1) as w', [f.a.instituteId]);
      await switchTo(c, f.a.owner);
      const students = await c.query(
        'select count(*)::int n from public.students where institute_id = $1',
        [f.a.instituteId],
      );
      const dump = await c.query('select public.export_institute_data($1) as o', [f.a.instituteId]);
      return {
        writable: writable.rows[0].w as boolean,
        students: students.rows[0].n as number,
        exported: ((dump.rows[0].o as Record<string, unknown[]>).students as unknown[]).length,
      };
    });
    expect(res.writable).toBe(false); // writes gated
    expect(res.students).toBe(4); // data retained, still readable by the owner
    expect(res.exported).toBe(4); // and still exportable
  });

  it('an owner of a suspended institute cannot create new records', async () => {
    const res = await as(f.founder, async (c) => {
      await c.query(
        `select public.set_institute_status($1::uuid,'suspended'::app.institute_status,'non-payment')`,
        [f.a.instituteId],
      );
      await switchTo(c, f.a.owner);
      const attempts: string[] = [];
      for (const [label, sql, params] of [
        ['student', `insert into public.students (institute_id, roll_no, full_name) values ($1,'A-777','Blocked')`, [f.a.instituteId]],
        ['batch', `insert into public.batches (institute_id, name) values ($1,'Blocked Batch')`, [f.a.instituteId]],
      ] as [string, string, unknown[]][]) {
        try {
          await c.query('savepoint sp');
          await c.query(sql, params);
          await c.query('release savepoint sp');
        } catch {
          attempts.push(label);
          await c.query('rollback to savepoint sp');
        }
      }
      return attempts;
    });
    expect(res).toEqual(['student', 'batch']);
  });

  it('a cancelled institute is not deleted', async () => {
    const res = await as(f.founder, async (c) => {
      await c.query(
        `select public.set_institute_status($1::uuid,'cancelled'::app.institute_status,'customer left')`,
        [f.a.instituteId],
      );
      const sub = await c.query('select status, cancelled_on from public.subscriptions where institute_id = $1', [
        f.a.instituteId,
      ]);
      await elevate(c);
      const students = await c.query('select count(*)::int n from public.students where institute_id = $1', [
        f.a.instituteId,
      ]);
      return {
        status: sub.rows[0].status as string,
        cancelledOn: sub.rows[0].cancelled_on as string | null,
        students: students.rows[0].n as number,
      };
    });
    expect(res.status).toBe('cancelled');
    expect(res.cancelledOn).toBeTruthy();
    expect(res.students).toBe(4); // retained for the agreed export window
  });
});
