/**
 * EduDesk seed — the Phase 1 end-to-end flow, executed as the real
 * actors through the real RPCs and the real RLS policies.
 *
 *   founder creates Institute A
 *     -> owner activates via a single-use invitation
 *     -> owner creates subjects, a batch, students, a teacher
 *     -> owner invites the teacher and a parent
 *     -> teacher submits attendance and enters marks
 *     -> owner finalises and publishes the examination
 *     -> parent reads their own child's attendance, marks and rank
 *
 * Then the whole thing again as Institute B, so cross-tenant isolation
 * has something real to be tested against.
 *
 * All data is fictional.
 */
import { randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { asAdmin, asCommitted, type Actor } from './harness';

export interface InstituteFixture {
  instituteId: string;
  code: string;
  slug: string;
  owner: Actor;
  teacher: Actor;
  parent: Actor;
  batchId: string;
  mathId: string;
  scienceId: string;
  teacherId: string;
  students: { id: string; name: string; roll: string }[];
  examId: string;
  mathPaperId: string;
  sciencePaperId: string;
  /** A second examination left in draft, so marks-entry rules can be tested. */
  draftExamId: string;
  draftMathPaperId: string;
  linkedStudentId: string;
  feeInvoiceId: string;
}

export interface Fixtures {
  founder: Actor;
  outsider: Actor;
  a: InstituteFixture;
  b: InstituteFixture;
}

const FIXTURE_PATH = join(__dirname, 'fixtures', 'seed.json');

/** Create an auth user the way Supabase Auth would, then let the
 *  trigger from migration 0010 create the matching profile. */
async function createUser(email: string, fullName: string, label: string): Promise<Actor> {
  const id = randomUUID();
  await asAdmin(async (c) => {
    await c.query(
      `insert into auth.users (id, email, raw_user_meta_data)
       values ($1, $2, jsonb_build_object('full_name', $3::text))`,
      [id, email, fullName],
    );
  });
  return { id, email, role: 'authenticated', label };
}

function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(`seed assertion failed: ${message}`);
}

async function buildInstitute(
  founder: Actor,
  spec: {
    name: string;
    slug: string;
    ownerEmail: string;
    ownerName: string;
    teacherEmail: string;
    teacherName: string;
    parentEmail: string;
    parentName: string;
    batchName: string;
    examName: string;
    students: { name: string; roll: string }[];
    /** total marks per student, in the order of `students`: [math, science] */
    marks: ([number, number] | [number, 'absent'])[];
    label: string;
  },
): Promise<InstituteFixture> {
  // --- founder creates the institute (section 6, steps 2-9) -----------
  const created = await asCommitted(founder, async (c) => {
    const r = await c.query(
      `select public.create_institute(
         $1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::boolean, $10::text
       ) as out`,
      [
        spec.name, spec.slug, spec.ownerName, spec.ownerEmail, '+91 90000 00001',
        'Nagpur', 'Maharashtra', 'classic_academic', true, 'UPI-SETUP-REF',
      ],
    );
    return r.rows[0].out as {
      institute_id: string; code: string; slug: string; invitation_token: string;
    };
  });
  expect(!!created.invitation_token, 'founder received an owner invitation token');

  const owner = await createUser(spec.ownerEmail, spec.ownerName, `${spec.label} owner`);
  const teacherUser = await createUser(spec.teacherEmail, spec.teacherName, `${spec.label} teacher`);
  const parentUser = await createUser(spec.parentEmail, spec.parentName, `${spec.label} parent`);

  // --- owner activates their account ---------------------------------
  const accepted = await asCommitted(owner, async (c) => {
    const r = await c.query(`select public.accept_invitation($1::text) as out`, [created.invitation_token]);
    return r.rows[0].out as { ok: boolean; role: string };
  });
  expect(accepted.ok && accepted.role === 'owner', 'owner invitation accepted');

  // --- owner builds the institute ------------------------------------
  const built = await asCommitted(owner, async (c) => {
    const math = await c.query(
      `insert into public.subjects (institute_id, name, code) values ($1,'Mathematics','MATH') returning id`,
      [created.institute_id],
    );
    const science = await c.query(
      `insert into public.subjects (institute_id, name, code) values ($1,'Science','SCI') returning id`,
      [created.institute_id],
    );
    const batch = await c.query(
      `insert into public.batches (institute_id, name, academic_year, class_level, start_time, end_time)
       values ($1,$2,'2026-27','Class 10','07:00','09:00') returning id`,
      [created.institute_id, spec.batchName],
    );

    const students: { id: string; name: string; roll: string }[] = [];
    for (const s of spec.students) {
      const row = await c.query(
        `insert into public.students
           (institute_id, roll_no, full_name, date_of_birth, guardian_name, guardian_phone, class_level)
         values ($1,$2,$3,'2010-06-15',$4,'+91 90000 00009','Class 10') returning id`,
        [created.institute_id, s.roll, s.name, spec.parentName],
      );
      students.push({ id: row.rows[0].id as string, name: s.name, roll: s.roll });
      await c.query(
        `insert into public.student_enrolments (institute_id, student_id, batch_id) values ($1,$2,$3)`,
        [created.institute_id, row.rows[0].id, batch.rows[0].id],
      );
    }

    // Teacher profile, then assignment to both subjects of this batch.
    const teacher = await c.query(
      `insert into public.teachers (institute_id, full_name, email, phone, qualification)
       values ($1,$2,$3,'+91 90000 00002','M.Sc B.Ed') returning id`,
      [created.institute_id, spec.teacherName, spec.teacherEmail],
    );
    for (const subj of [math.rows[0].id, science.rows[0].id]) {
      await c.query(
        `insert into public.teacher_assignments (institute_id, teacher_id, batch_id, subject_id)
         values ($1,$2,$3,$4)`,
        [created.institute_id, teacher.rows[0].id, batch.rows[0].id, subj],
      );
    }

    // Timetable
    await c.query(
      `insert into public.class_schedules (institute_id, batch_id, subject_id, teacher_id, day_of_week, start_time, end_time, room)
       values ($1,$2,$3,$4,1,'07:00','08:00','Room 1'), ($1,$2,$5,$4,2,'08:00','09:00','Room 1')`,
      [created.institute_id, batch.rows[0].id, math.rows[0].id, teacher.rows[0].id, science.rows[0].id],
    );

    // Examination with two papers of 50 marks each.
    const exam = await c.query(
      `insert into public.examinations (institute_id, batch_id, name, exam_date, created_by)
       values ($1,$2,$3, current_date - 2, $4) returning id`,
      [created.institute_id, batch.rows[0].id, spec.examName, owner.id],
    );
    const mathPaper = await c.query(
      `insert into public.examination_subjects (institute_id, examination_id, subject_id, max_marks, pass_marks)
       values ($1,$2,$3,50,17) returning id`,
      [created.institute_id, exam.rows[0].id, math.rows[0].id],
    );
    const sciPaper = await c.query(
      `insert into public.examination_subjects (institute_id, examination_id, subject_id, max_marks, pass_marks)
       values ($1,$2,$3,50,17) returning id`,
      [created.institute_id, exam.rows[0].id, science.rows[0].id],
    );

    // A second examination that stays in draft: marks-entry validation
    // and permission rules need an open examination to act on.
    const draftExam = await c.query(
      `insert into public.examinations (institute_id, batch_id, name, exam_date, created_by)
       values ($1,$2,$3, current_date + 7, $4) returning id`,
      [created.institute_id, batch.rows[0].id, `${spec.examName} (upcoming)`, owner.id],
    );
    const draftMathPaper = await c.query(
      `insert into public.examination_subjects (institute_id, examination_id, subject_id, max_marks, pass_marks)
       values ($1,$2,$3,50,17) returning id`,
      [created.institute_id, draftExam.rows[0].id, math.rows[0].id],
    );

    // Announcement for teachers and parents.
    await c.query(
      `insert into public.announcements (institute_id, title, body, audience, published_at, created_by)
       values ($1, 'Unit test results next week', 'Report cards will be shared on the parent portal.',
               '{teacher,parent}', now(), $2)`,
      [created.institute_id, owner.id],
    );

    // Fees: a monthly plan, one invoice, one partial offline payment.
    const plan = await c.query(
      `insert into public.fee_plans (institute_id, name, total_paise, instalments, frequency)
       values ($1, 'Class 10 Monthly', 150000, 1, 'monthly') returning id`,
      [created.institute_id],
    );
    const invoice = await c.query(
      `insert into public.fee_invoices (institute_id, student_id, fee_plan_id, invoice_no, period_label, amount_paise, due_date)
       values ($1,$2,$3,$4,'Dec 2026',150000, current_date + 5) returning id`,
      [created.institute_id, students[0].id, plan.rows[0].id, `FEE-${spec.slug.toUpperCase()}-001`],
    );
    await c.query(
      `insert into public.fee_payments (institute_id, invoice_id, student_id, amount_paise, method, receipt_no)
       values ($1,$2,$3,100000,'upi',$4)`,
      [created.institute_id, invoice.rows[0].id, students[0].id, `RCPT-${spec.slug.toUpperCase()}-001`],
    );

    // Invitations for the teacher and the parent of the first student.
    const tInv = await c.query(
      `select public.create_invitation($1::uuid, $2::text, 'teacher'::app.institute_role, '{}'::uuid[], '{}'::text[], 7) as out`,
      [created.institute_id, spec.teacherEmail],
    );
    const pInv = await c.query(
      `select public.create_invitation($1::uuid, $2::text, 'parent'::app.institute_role, $3::uuid[], '{}'::text[], 7) as out`,
      [created.institute_id, spec.parentEmail, [students[0].id]],
    );

    return {
      mathId: math.rows[0].id as string,
      scienceId: science.rows[0].id as string,
      batchId: batch.rows[0].id as string,
      teacherId: teacher.rows[0].id as string,
      students,
      examId: exam.rows[0].id as string,
      mathPaperId: mathPaper.rows[0].id as string,
      sciencePaperId: sciPaper.rows[0].id as string,
      draftExamId: draftExam.rows[0].id as string,
      draftMathPaperId: draftMathPaper.rows[0].id as string,
      feeInvoiceId: invoice.rows[0].id as string,
      teacherToken: (tInv.rows[0].out as { token: string }).token,
      parentToken: (pInv.rows[0].out as { token: string }).token,
    };
  });

  // --- teacher and parent accept their invitations --------------------
  const tAccept = await asCommitted(teacherUser, async (c) => {
    const r = await c.query(`select public.accept_invitation($1::text) as out`, [built.teacherToken]);
    return r.rows[0].out as { ok: boolean; role: string };
  });
  expect(tAccept.ok && tAccept.role === 'teacher', 'teacher invitation accepted');

  const pAccept = await asCommitted(parentUser, async (c) => {
    const r = await c.query(`select public.accept_invitation($1::text) as out`, [built.parentToken]);
    return r.rows[0].out as { ok: boolean; students_linked: number };
  });
  expect(pAccept.ok && pAccept.students_linked === 1, 'parent invitation accepted and child linked');

  // --- teacher submits attendance for two days -----------------------
  await asCommitted(teacherUser, async (c) => {
    for (const offset of [2, 1]) {
      const marks = built.students.map((s, i) => ({
        student_id: s.id,
        mark: i === built.students.length - 1 && offset === 1 ? 'absent' : 'present',
      }));
      await c.query(
        `select public.submit_attendance($1::uuid,$2::uuid,$3::uuid, current_date - $4::int, 1::smallint, $5::jsonb, null)`,
        [created.institute_id, built.batchId, built.mathId, offset, JSON.stringify(marks)],
      );
    }
  });

  // --- teacher enters marks as a draft -------------------------------
  await asCommitted(teacherUser, async (c) => {
    const mathEntries = built.students.map((s, i) => ({
      student_id: s.id, marks: spec.marks[i][0], absent: false,
    }));
    const sciEntries = built.students.map((s, i) => {
      const v = spec.marks[i][1];
      return v === 'absent'
        ? { student_id: s.id, absent: true }
        : { student_id: s.id, marks: v, absent: false };
    });
    await c.query(`select public.save_marks($1::uuid, $2::jsonb, false)`, [built.mathPaperId, JSON.stringify(mathEntries)]);
    await c.query(`select public.save_marks($1::uuid, $2::jsonb, false)`, [built.sciencePaperId, JSON.stringify(sciEntries)]);
  });

  // --- owner finalises and publishes ---------------------------------
  await asCommitted(owner, async (c) => {
    const mathEntries = built.students.map((s, i) => ({
      student_id: s.id, marks: spec.marks[i][0], absent: false,
    }));
    const sciEntries = built.students.map((s, i) => {
      const v = spec.marks[i][1];
      return v === 'absent'
        ? { student_id: s.id, absent: true }
        : { student_id: s.id, marks: v, absent: false };
    });
    await c.query(`select public.save_marks($1::uuid, $2::jsonb, true)`, [built.mathPaperId, JSON.stringify(mathEntries)]);
    await c.query(`select public.save_marks($1::uuid, $2::jsonb, true)`, [built.sciencePaperId, JSON.stringify(sciEntries)]);
    const pub = await c.query(`select public.publish_examination($1::uuid) as out`, [built.examId]);
    expect((pub.rows[0].out as { ok: boolean }).ok, 'examination published');

    // Publish the website so the public-site tests have something real.
    await c.query(
      `update public.website_configs
          set is_published = true, headline = $2, about = 'A fictional coaching institute used for testing.'
        where institute_id = $1`,
      [created.institute_id, spec.name],
    );
  });

  return {
    instituteId: created.institute_id,
    code: created.code,
    slug: created.slug,
    owner,
    teacher: teacherUser,
    parent: parentUser,
    batchId: built.batchId,
    mathId: built.mathId,
    scienceId: built.scienceId,
    teacherId: built.teacherId,
    students: built.students,
    examId: built.examId,
    mathPaperId: built.mathPaperId,
    sciencePaperId: built.sciencePaperId,
    draftExamId: built.draftExamId,
    draftMathPaperId: built.draftMathPaperId,
    linkedStudentId: built.students[0].id,
    feeInvoiceId: built.feeInvoiceId,
  };
}

export async function seed(): Promise<Fixtures> {
  // The founder flag is a bootstrap fact, set once by an administrator
  // with direct database access — exactly as it would be on Supabase.
  // No application code path can set it (see migration 0009: the
  // is_founder column is not in any UPDATE grant).
  const founder = await createUser('founder@edudesk.test', 'EduDesk Founder', 'founder');
  await asAdmin(async (c) => {
    await c.query(`update public.profiles set is_founder = true where id = $1`, [founder.id]);
    await c.query(
      `insert into public.platform_expenses (category, description, amount_paise, recorded_by)
       values ('marketing', 'Launch pamphlets', 450000, $1), ('other', 'Domain and hosting', 120000, $1)`,
      [founder.id],
    );
  });

  const outsider = await createUser('nobody@elsewhere.test', 'Unaffiliated Person', 'outsider');

  const a = await buildInstitute(founder, {
    label: 'Institute A',
    name: 'Shiksha Classes',
    slug: 'shiksha-classes',
    ownerEmail: 'owner.a@shiksha.test',
    ownerName: 'Rohit Deshmukh',
    teacherEmail: 'teacher.a@shiksha.test',
    teacherName: 'Anita Kulkarni',
    parentEmail: 'parent.a@shiksha.test',
    parentName: 'Sunita Joshi',
    batchName: 'Class 10 Morning',
    examName: 'Unit Test 1',
    students: [
      { name: 'Aarav Joshi', roll: 'A-001' },
      { name: 'Diya Patil', roll: 'A-002' },
      { name: 'Kabir Rane', roll: 'A-003' },
      { name: 'Meera Shinde', roll: 'A-004' },
    ],
    // Aarav and Kabir tie on 80 to exercise tied ranks; Meera is absent
    // for Science, which counts as 0 but still ranks her.
    marks: [[42, 38], [45, 40], [42, 38], [44, 'absent']],
  });

  const b = await buildInstitute(founder, {
    label: 'Institute B',
    name: 'Pragati Academy',
    slug: 'pragati-academy',
    ownerEmail: 'owner.b@pragati.test',
    ownerName: 'Meena Iyer',
    teacherEmail: 'teacher.b@pragati.test',
    teacherName: 'Vikram Rao',
    parentEmail: 'parent.b@pragati.test',
    parentName: 'Ramesh Nair',
    batchName: 'Class 12 Evening',
    examName: 'Term Test 1',
    students: [
      { name: 'Ishaan Nair', roll: 'B-001' },
      { name: 'Tara Menon', roll: 'B-002' },
    ],
    marks: [[31, 29], [48, 46]],
  });

  const fixtures: Fixtures = { founder, outsider, a, b };
  mkdirSync(dirname(FIXTURE_PATH), { recursive: true });
  writeFileSync(FIXTURE_PATH, JSON.stringify(fixtures, null, 2));
  return fixtures;
}

export function loadFixtures(): Fixtures {
  return require(FIXTURE_PATH) as Fixtures;
}
