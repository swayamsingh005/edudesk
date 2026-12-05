/**
 * REST API verification.
 *
 * The SQL suites prove the policies. This suite proves that the queries
 * the application actually writes work over the same HTTP API Supabase
 * serves — PostgREST — with a real signed JWT, and that RLS still scopes
 * the results when the request arrives that way.
 *
 * It uses PostgrestClient, the very query builder `@supabase/supabase-js`
 * uses underneath, so these are the exact query chains from the pages in
 * src/app: a column renamed in a migration, an RPC argument renamed, or a
 * policy that silently filters a page's rows would fail here.
 *
 * Needs a local PostgREST on EDUDESK_TEST_REST_URL (see
 * scripts/start-postgrest.sh). Skips cleanly when it is not running, so
 * `npm test` works without it.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PostgrestClient } from '@supabase/postgrest-js';
import { mintToken } from './jwt';
import { loadFixtures } from './seed';
import { asAdmin, closePool } from './harness';

const REST_URL = process.env.EDUDESK_TEST_REST_URL ?? 'http://localhost:3101';
const f = loadFixtures();

/**
 * These tests go over HTTP, so they cannot be wrapped in a transaction
 * the way the SQL suites are: their writes commit for real. That is the
 * point — but it means this suite has to put the fixtures back, or the
 * exact counts the other suites assert would drift depending on which
 * file ran first.
 */
afterAll(async () => {
  if (available) {
    await asAdmin(async (c) => {
      await c.query(
        `delete from public.attendance_sessions
          where institute_id = $1 and batch_id = $2 and subject_id = $3 and period_no = 3`,
        [f.a.instituteId, f.a.batchId, f.a.scienceId],
      );
      await c.query('delete from public.examination_results where examination_subject_id = $1', [
        f.a.draftMathPaperId,
      ]);
      await c.query(
        `delete from public.admission_enquiries where student_name = 'REST Verification Child'`,
      );
      await c.query(`update public.examinations set status = 'draft' where id = $1`, [
        f.a.draftExamId,
      ]);
      // Audit rows are append-only by design; the entries this suite
      // produced are left in place, and no other suite asserts an exact
      // audit count.
    });
  }
  await closePool();
});

async function restReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${REST_URL}/`, {
      signal: AbortSignal.timeout(2500),
      headers: { Authorization: `Bearer ${mintToken({ role: 'anon' })}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}

let available = false;
beforeAll(async () => {
  available = await restReachable();
  if (!available) {
    process.stdout.write(
      `\n  REST verification skipped: no PostgREST at ${REST_URL}.\n` +
        '  Start one with: bash scripts/start-postgrest.sh\n\n',
    );
  }
});

/** A client that speaks to PostgREST as a specific signed-in person. */
function clientFor(actor: { id: string | null; email?: string }) {
  const token = mintToken(
    actor.id
      ? { sub: actor.id, role: 'authenticated', email: actor.email ?? null }
      : { role: 'anon' },
  );
  return new PostgrestClient(REST_URL, {
    headers: { Authorization: `Bearer ${token}`, apikey: token },
  });
}

describe.runIf(process.env.EDUDESK_SKIP_REST !== '1')('REST API', () => {
  it('owner dashboard queries all succeed and are scoped to one institute', async () => {
    if (!available) return;
    const db = clientFor(f.a.owner);

    // Exactly the calls made by src/app/owner/[instituteId]/page.tsx
    const overview = await db.rpc('institute_overview', { p_institute: f.a.instituteId });
    expect(overview.error).toBeNull();
    expect((overview.data as { students_active: number }).students_active).toBe(4);

    const exams = await db
      .from('examinations')
      .select('id, name, exam_date, status, batch_id')
      .eq('institute_id', f.a.instituteId)
      .order('exam_date', { ascending: false })
      .limit(5);
    expect(exams.error).toBeNull();
    expect((exams.data ?? []).length).toBeGreaterThan(0);

    const admissions = await db
      .from('students')
      .select('id, full_name, roll_no, admission_date, class_level')
      .eq('institute_id', f.a.instituteId)
      .eq('status', 'active')
      .order('admission_date', { ascending: false })
      .limit(5);
    expect(admissions.error).toBeNull();
    expect(admissions.data).toHaveLength(4);

    const announcements = await db
      .from('announcements')
      .select('id, title, body, audience, published_at')
      .eq('institute_id', f.a.instituteId);
    expect(announcements.error).toBeNull();
  });

  it('owner students page queries succeed, including the joins it builds by hand', async () => {
    if (!available) return;
    const db = clientFor(f.a.owner);

    for (const query of [
      db
        .from('students')
        .select(
          'id, full_name, roll_no, class_level, guardian_name, guardian_phone, status, admission_date',
        )
        .eq('institute_id', f.a.instituteId),
      db.from('batches').select('id, name, is_active').eq('institute_id', f.a.instituteId),
      db
        .from('student_enrolments')
        .select('student_id, batch_id, is_active')
        .eq('institute_id', f.a.instituteId),
      db
        .from('parent_student_links')
        .select('student_id, parent_user_id, verified_at')
        .eq('institute_id', f.a.instituteId),
    ]) {
      const { error } = await query;
      expect(error).toBeNull();
    }
  });

  it('owner exam detail page gets its report through the RPC', async () => {
    if (!available) return;
    const db = clientFor(f.a.owner);

    const report = await db.rpc('exam_batch_report', { p_exam: f.a.examId });
    expect(report.error).toBeNull();
    const rows = report.data as { full_name: string; rank: number | null }[];
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.full_name === 'Diya Patil')?.rank).toBe(1);
  });

  it('teacher queries return only the assigned batch over REST', async () => {
    if (!available) return;
    const db = clientFor(f.a.teacher);

    const batches = await db.from('batches').select('id, name').eq('institute_id', f.a.instituteId);
    expect(batches.error).toBeNull();
    expect(batches.data).toHaveLength(1);

    const students = await db.from('students').select('id, full_name');
    expect(students.error).toBeNull();
    expect(students.data).toHaveLength(4);

    // Finance is refused at the data layer, not hidden in the page.
    const fees = await db.from('fee_invoices').select('id');
    expect(fees.error).toBeNull();
    expect(fees.data).toHaveLength(0);
  });

  it('teacher attendance submission works over REST with the page’s own payload', async () => {
    if (!available) return;
    const db = clientFor(f.a.teacher);

    const marks = f.a.students.map((s, i) => ({
      student_id: s.id,
      mark: i === 0 ? 'leave' : 'present',
      remark: i === 0 ? 'Family function' : null,
    }));

    const res = await db.rpc('submit_attendance', {
      p_institute: f.a.instituteId,
      p_batch: f.a.batchId,
      p_subject: f.a.scienceId,
      p_date: new Date().toISOString().slice(0, 10),
      p_period: 3,
      p_marks: marks,
      p_note: 'Recorded through the REST verification suite',
    });
    expect(res.error).toBeNull();
    expect((res.data as { records: number }).records).toBe(4);

    // Re-submitting the same class updates rather than duplicating.
    const again = await db.rpc('submit_attendance', {
      p_institute: f.a.instituteId,
      p_batch: f.a.batchId,
      p_subject: f.a.scienceId,
      p_date: new Date().toISOString().slice(0, 10),
      p_period: 3,
      p_marks: marks.map((m) => ({ ...m, mark: 'present', remark: null })),
      p_note: null,
    });
    expect(again.error).toBeNull();

    const sessions = await db
      .from('attendance_sessions')
      .select('id')
      .eq('batch_id', f.a.batchId)
      .eq('subject_id', f.a.scienceId)
      .eq('period_no', 3);
    expect(sessions.data).toHaveLength(1);
  });

  it('marks entry over REST enforces the paper maximum', async () => {
    if (!available) return;
    const db = clientFor(f.a.teacher);

    const tooHigh = await db.rpc('save_marks', {
      p_paper: f.a.draftMathPaperId,
      p_entries: [{ student_id: f.a.students[0].id, marks: 500, absent: false }],
      p_finalise: false,
    });
    expect(tooHigh.error).not.toBeNull();
    expect(tooHigh.error?.message).toMatch(/outside the range/i);

    const fine = await db.rpc('save_marks', {
      p_paper: f.a.draftMathPaperId,
      p_entries: f.a.students.map((s) => ({ student_id: s.id, marks: 33, absent: false })),
      p_finalise: false,
    });
    expect(fine.error).toBeNull();
    expect((fine.data as { saved: number }).saved).toBe(4);
  });

  it('parent dashboard queries return one child and that child’s report', async () => {
    if (!available) return;
    const db = clientFor(f.a.parent);

    const children = await db
      .from('students')
      .select('id, full_name, roll_no, class_level')
      .eq('institute_id', f.a.instituteId);
    expect(children.error).toBeNull();
    expect(children.data).toHaveLength(1);

    const attendance = await db.rpc('student_attendance_summary', {
      p_student: f.a.linkedStudentId,
      p_from: null,
      p_to: null,
    });
    expect(attendance.error).toBeNull();

    const history = await db.rpc('student_exam_history', { p_student: f.a.linkedStudentId });
    expect(history.error).toBeNull();
    expect((history.data as unknown[]).length).toBeGreaterThan(0);

    const report = await db.rpc('exam_student_report', {
      p_exam: f.a.examId,
      p_student: f.a.linkedStudentId,
    });
    expect(report.error).toBeNull();
    const r = report.data as { rank: number; batch_size: number; subjects: unknown[] };
    expect(r.rank).toBe(2);
    expect(r.batch_size).toBe(4);
    expect(r.subjects).toHaveLength(2);

    const log = await db.rpc('student_attendance_history', {
      p_student: f.a.linkedStudentId,
      p_limit: 30,
    });
    expect(log.error).toBeNull();
    // Column names the parent page reads.
    const first = (log.data as { session_date: string; subject_name: string; mark: string }[])[0];
    expect(first.session_date).toBeTruthy();
    expect(first.subject_name).toBeTruthy();
    expect(first.mark).toBeTruthy();
  });

  it('a parent cannot reach another child through the REST API', async () => {
    if (!available) return;
    const db = clientFor(f.a.parent);
    const classmate = f.a.students.find((s) => s.id !== f.a.linkedStudentId)!;

    const direct = await db.from('students').select('full_name').eq('id', classmate.id);
    expect(direct.data).toHaveLength(0);

    const viaRpc = await db.rpc('exam_student_report', {
      p_exam: f.a.examId,
      p_student: classmate.id,
    });
    expect(viaRpc.error).not.toBeNull();
    expect(viaRpc.error?.message).toMatch(/not authorised/i);

    const batchWide = await db.rpc('exam_batch_report', { p_exam: f.a.examId });
    expect(batchWide.error).not.toBeNull();
  });

  it('cross-institute requests return nothing over REST', async () => {
    if (!available) return;
    const db = clientFor(f.a.owner);

    for (const table of ['students', 'batches', 'examination_results', 'fee_invoices'] as const) {
      const { data, error } = await db.from(table).select('id').eq('institute_id', f.b.instituteId);
      expect(error).toBeNull();
      expect(data, `${table} leaked across institutes`).toHaveLength(0);
    }

    const foreign = await db.rpc('institute_overview', { p_institute: f.b.instituteId });
    expect(foreign.error).not.toBeNull();
  });

  it('founder sees business data but no child records over REST', async () => {
    if (!available) return;
    const db = clientFor(f.founder);

    const overview = await db.rpc('platform_overview');
    expect(overview.error).toBeNull();
    expect((overview.data as { institutes_total: number }).institutes_total).toBe(2);

    const institutes = await db.from('institutes').select('id, code, name, status');
    expect(institutes.data).toHaveLength(2);

    for (const table of ['students', 'attendance_records', 'examination_results'] as const) {
      const { data } = await db.from(table).select('id');
      expect(data, `founder read ${table}`).toHaveLength(0);
    }
  });

  it('the anonymous public site reads the two views and nothing else', async () => {
    if (!available) return;
    const db = clientFor({ id: null });

    const site = await db.from('v_public_sites').select('*').eq('slug', f.a.slug).maybeSingle();
    expect(site.error).toBeNull();
    expect((site.data as { name: string }).name).toBe('Shiksha Classes');
    // The allow-list holds over the wire too.
    expect(Object.keys(site.data as object)).not.toContain('owner_email');

    const sections = await db
      .from('v_public_site_sections')
      .select('*')
      .eq('slug', f.a.slug)
      .order('sort_order');
    expect(sections.error).toBeNull();

    for (const table of ['students', 'examination_results', 'attendance_records', 'institutes'] as const) {
      const { data, error } = await db.from(table).select('id');
      const denied = error !== null || (data ?? []).length === 0;
      expect(denied, `anon reached ${table} over REST`).toBe(true);
    }
  });

  it('the public enquiry form is the only anonymous write', async () => {
    if (!available) return;
    const db = clientFor({ id: null });

    const good = await db.from('admission_enquiries').insert({
      institute_id: f.a.instituteId,
      student_name: 'REST Verification Child',
      guardian_name: 'REST Verification Parent',
      phone: '+91 90000 22222',
      class_level: 'Class 10',
      source: 'website',
    });
    expect(good.error).toBeNull();

    const wrongSource = await db.from('admission_enquiries').insert({
      institute_id: f.a.instituteId,
      student_name: 'Should Fail',
      source: 'walk_in',
    });
    expect(wrongSource.error).not.toBeNull();

    const readBack = await db.from('admission_enquiries').select('id');
    const denied = readBack.error !== null || (readBack.data ?? []).length === 0;
    expect(denied).toBe(true);

    const student = await db.from('students').insert({
      institute_id: f.a.instituteId,
      full_name: 'Injected Child',
    });
    expect(student.error).not.toBeNull();
  });

  it('the internal ranking engine is not exposed over REST', async () => {
    if (!available) return;
    const db = clientFor(f.a.owner);
    // app.exam_totals lives outside the exposed schema and has no grant.
    const res = await db.rpc('exam_totals', { p_exam: f.a.examId });
    expect(res.error).not.toBeNull();
  });

  it('privileged RPCs refuse an anonymous caller over REST', async () => {
    if (!available) return;
    const db = clientFor({ id: null });

    for (const fn of ['platform_overview', 'my_memberships'] as const) {
      const res = await db.rpc(fn);
      expect(res.error, `anon could call ${fn}`).not.toBeNull();
    }
  });
});
