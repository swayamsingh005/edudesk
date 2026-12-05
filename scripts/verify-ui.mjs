#!/usr/bin/env node
/**
 * Renders every page of the running application as each role and checks
 * what actually comes back.
 *
 * It is a verification harness, not part of the product: it signs in
 * against the local Supabase stand-in, builds the session cookie the way
 * `@supabase/ssr` does, and asserts on the served HTML. The point is to
 * catch a page that compiles but renders empty, and to confirm from the
 * outside that one role's page never contains another child's name.
 *
 * Usage (see docs/VERIFY.md):
 *   node scripts/verify-ui.mjs
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = process.env.EDUDESK_APP_URL ?? 'http://localhost:3100';
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost:3200';
const FIXTURES = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'tests', 'fixtures', 'seed.json'), 'utf8'),
);

// @supabase/ssr derives the cookie name from the project host.
const COOKIE_NAME = `sb-${new URL(SUPA).hostname.split('.')[0]}-auth-token`;
const CHUNK = 3180;

async function signIn(email) {
  const res = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'verification-only' }),
  });
  if (!res.ok) throw new Error(`sign-in failed for ${email}: ${res.status}`);
  return res.json();
}

/** The same encoding @supabase/ssr writes: base64 JSON, chunked. */
function sessionCookies(session) {
  const value = `base64-${Buffer.from(JSON.stringify(session)).toString('base64')}`;
  if (value.length <= CHUNK) return [`${COOKIE_NAME}=${value}`];
  const parts = [];
  for (let i = 0, n = 0; i < value.length; i += CHUNK, n += 1) {
    parts.push(`${COOKIE_NAME}.${n}=${value.slice(i, i + CHUNK)}`);
  }
  return parts;
}

async function getPage(path, cookies = []) {
  const res = await fetch(`${APP}${path}`, {
    headers: cookies.length ? { Cookie: cookies.join('; ') } : {},
    redirect: 'manual',
  });
  const body = res.status >= 300 && res.status < 400 ? '' : await res.text();
  return { status: res.status, location: res.headers.get('location'), body };
}

let pass = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    pass += 1;
    process.stdout.write(`  ok   ${name}\n`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    process.stdout.write(`  FAIL ${name}${detail ? ` — ${detail}` : ''}\n`);
  }
}

function section(title) {
  process.stdout.write(`\n${title}\n`);
}

const a = FIXTURES.a;
const b = FIXTURES.b;
const classmates = a.students.filter((s) => s.id !== a.linkedStudentId);

async function run() {
  process.stdout.write(`Verifying ${APP} against ${SUPA}\n`);

  // ---------------------------------------------------------------- public
  section('Public pages (no session)');
  for (const [path, needle] of [
    ['/', 'Your coaching institute runs on registers'],
    ['/login', 'Sign in to EduDesk'],
    ['/privacy', 'How EduDesk handles student data'],
    [`/site/${a.slug}`, 'Enquire about admission'],
  ]) {
    const r = await getPage(path);
    check(`${path} renders`, r.status === 200 && r.body.includes(needle), `status ${r.status}`);
  }

  const site = await getPage(`/site/${a.slug}`);
  check(
    'public site shows institute-authored content',
    site.body.includes('Shiksha Classes') && site.body.includes('Mathematics') === false,
  );
  for (const s of a.students) {
    check(`public site hides "${s.name}"`, !site.body.includes(s.name));
  }
  // A new institute's site starts with no contact details at all: the
  // owner's private business email is never published by default.
  check('public site does not publish the owner email', !site.body.includes('owner.a@shiksha.test'));

  const missing = await getPage('/site/no-such-institute');
  check('unknown slug is not found', missing.status === 404);

  section('Private pages are refused without a session');
  for (const path of [
    '/founder',
    `/owner/${a.instituteId}`,
    `/teacher/${a.instituteId}`,
    `/parent/${a.instituteId}`,
  ]) {
    const r = await getPage(path);
    check(
      `${path} redirects to sign-in`,
      r.status === 307 || r.status === 302,
      `status ${r.status}`,
    );
    check(`${path} sends no data`, r.body.length === 0);
  }

  // ---------------------------------------------------------------- founder
  section('Founder');
  const founder = sessionCookies(await signIn('founder@edudesk.test'));
  const fOverview = await getPage('/founder', founder);
  check('overview renders', fOverview.status === 200);
  check('shows monthly recurring revenue', fOverview.body.includes('₹1,598'), 'two institutes at ₹799');
  check('shows institute count', fOverview.body.includes('Shiksha Classes'));
  check('shows aggregate student count only', fOverview.body.includes('Students and teachers'));
  for (const s of [...a.students, ...b.students]) {
    check(`founder overview hides "${s.name}"`, !fOverview.body.includes(s.name));
  }

  const fInstitutes = await getPage('/founder/institutes', founder);
  check('institutes list renders', fInstitutes.status === 200 && fInstitutes.body.includes('EDU-0001'));
  check('create-institute form present', fInstitutes.body.includes('Create institute'));

  const fDetail = await getPage(`/founder/institutes/${a.instituteId}`, founder);
  check('institute detail renders', fDetail.status === 200);
  check('shows onboarding progress', fDetail.body.includes('Owner activated their account'));
  check('shows payment history', fDetail.body.includes('Installation'));
  for (const s of a.students) {
    check(`institute detail hides "${s.name}"`, !fDetail.body.includes(s.name));
  }

  for (const [path, needle] of [
    ['/founder/customers', 'Sales pipeline'],
    ['/founder/finance', 'Operating surplus'],
    ['/founder/system', 'Audit log'],
  ]) {
    const r = await getPage(path, founder);
    check(`${path} renders`, r.status === 200 && r.body.includes(needle), `status ${r.status}`);
  }

  // ---------------------------------------------------------------- owner
  section('Owner of Institute A');
  const owner = sessionCookies(await signIn('owner.a@shiksha.test'));

  const oOverview = await getPage(`/owner/${a.instituteId}`, owner);
  check('overview renders', oOverview.status === 200);
  check('shows four students', oOverview.body.includes('>4<'));
  check('shows fees collected', oOverview.body.includes('₹1,000'));
  check('lists the examination', oOverview.body.includes('Unit Test 1'));

  const oStudents = await getPage(`/owner/${a.instituteId}/students`, owner);
  check('students page renders all four', a.students.every((s) => oStudents.body.includes(s.name)));
  check('shows batch enrolment', oStudents.body.includes('Class 10 Morning'));
  check('parent-invite form present', oStudents.body.includes('Create parent invitation'));

  const oTeachers = await getPage(`/owner/${a.instituteId}/teachers`, owner);
  check('teachers page shows the teacher', oTeachers.body.includes('Anita Kulkarni'));
  check('shows the assignment', oTeachers.body.includes('Mathematics'));

  const oExam = await getPage(`/owner/${a.instituteId}/exams/${a.examId}`, owner);
  check('exam detail renders the batch report', oExam.status === 200);
  check('shows a rank of 1st', oExam.body.includes('1st'));
  check('shows the tie at 2nd', (oExam.body.match(/2nd/g) ?? []).length >= 2);
  check('shows published state', oExam.body.includes('Published'));

  for (const [path, needle] of [
    [`/owner/${a.instituteId}/batches`, 'Weekly timetable'],
    [`/owner/${a.instituteId}/fees`, 'Outstanding invoices'],
    [`/owner/${a.instituteId}/finance`, 'Income and expenses'],
    [`/owner/${a.instituteId}/admissions`, 'All enquiries'],
    [`/owner/${a.instituteId}/website`, 'Page content and design'],
    [`/owner/${a.instituteId}/settings`, 'Support access to your records'],
  ]) {
    const r = await getPage(path, owner);
    check(`${path} renders`, r.status === 200 && r.body.includes(needle), `status ${r.status}`);
  }

  section('Owner of A cannot open Institute B');
  for (const path of [
    `/owner/${b.instituteId}`,
    `/owner/${b.instituteId}/students`,
    `/owner/${b.instituteId}/fees`,
  ]) {
    const r = await getPage(path, owner);
    check(`${path} is refused`, r.status === 307 || r.status === 302, `status ${r.status}`);
  }
  const foreignExam = await getPage(`/owner/${a.instituteId}/exams/${b.examId}`, owner);
  check(
    "B's examination is not rendered inside A's workspace",
    !b.students.some((s) => foreignExam.body.includes(s.name)),
  );

  // ---------------------------------------------------------------- teacher
  section('Teacher of Institute A');
  const teacher = sessionCookies(await signIn('teacher.a@shiksha.test'));

  const tHome = await getPage(`/teacher/${a.instituteId}`, teacher);
  check('today page renders', tHome.status === 200);
  check('lists the assigned batch', tHome.body.includes('Class 10 Morning'));

  const tAttendance = await getPage(`/teacher/${a.instituteId}/attendance`, teacher);
  check('attendance register renders', tAttendance.status === 200);
  check('register lists every student', a.students.every((s) => tAttendance.body.includes(s.name)));
  check('register has a submit button', /Submit attendance for/.test(tAttendance.body));

  const tMarks = await getPage(`/teacher/${a.instituteId}/marks`, teacher);
  check('marks page renders', tMarks.status === 200);
  check('marks page offers a draft save', tMarks.body.includes('Save as draft'));

  const tStudents = await getPage(`/teacher/${a.instituteId}/students`, teacher);
  check('student list renders with attendance', tStudents.body.includes('attendance'));

  section('Teacher cannot reach finance or another institute');
  for (const path of [
    `/owner/${a.instituteId}`,
    `/owner/${a.instituteId}/finance`,
    `/teacher/${b.instituteId}`,
    '/founder',
  ]) {
    const r = await getPage(path, teacher);
    check(`${path} is refused`, r.status === 307 || r.status === 302, `status ${r.status}`);
  }

  // ---------------------------------------------------------------- parent
  section('Parent of Institute A');
  const parent = sessionCookies(await signIn('parent.a@shiksha.test'));

  const pHome = await getPage(`/parent/${a.instituteId}`, parent);
  check('children page renders', pHome.status === 200);
  check('shows the linked child', pHome.body.includes('Aarav Joshi'));
  for (const s of classmates) {
    check(`children page hides "${s.name}"`, !pHome.body.includes(s.name));
  }

  const pChild = await getPage(`/parent/${a.instituteId}/child/${a.linkedStudentId}`, parent);
  check('child page renders', pChild.status === 200);
  check('shows attendance percentage', pChild.body.includes('Attendance this month'));
  check('shows the published total 80', pChild.body.includes('80'));
  check('shows the rank as 2nd', pChild.body.includes('2nd'));
  check('shows the batch average', pChild.body.includes('Batch average'));
  check('shows subject-wise marks', pChild.body.includes('Mathematics') && pChild.body.includes('Science'));
  check('shows fee receipt', pChild.body.includes('Receipts'));
  for (const s of classmates) {
    check(`child page hides "${s.name}"`, !pChild.body.includes(s.name));
    check(`child page hides roll "${s.roll}"`, !pChild.body.includes(s.roll));
  }

  section("Parent cannot open a classmate's page or another role");
  for (const s of classmates) {
    const r = await getPage(`/parent/${a.instituteId}/child/${s.id}`, parent);
    check(
      `classmate ${s.roll} page is not found`,
      r.status === 404 || r.status === 307,
      `status ${r.status}`,
    );
    check(`classmate ${s.roll} name not leaked`, !r.body.includes(s.name));
  }
  for (const path of [
    `/owner/${a.instituteId}`,
    `/teacher/${a.instituteId}`,
    '/founder',
    `/parent/${b.instituteId}`,
  ]) {
    const r = await getPage(path, parent);
    check(`${path} is refused`, r.status === 307 || r.status === 302, `status ${r.status}`);
  }

  const pNotices = await getPage(`/parent/${a.instituteId}/notices`, parent);
  check('notices page renders the announcement', pNotices.body.includes('Unit test results next week'));

  section('Data export');
  const exportRes = await fetch(`${APP}/api/export/${a.instituteId}`, {
    headers: { Cookie: owner.join('; ') },
  });
  const dump = await exportRes.json();
  check('owner export succeeds', exportRes.status === 200);
  check('export carries four students', (dump.students ?? []).length === 4);
  check(
    'export is confined to one institute',
    (dump.students ?? []).every((s) => s.institute_id === a.instituteId),
  );
  const foreignExport = await fetch(`${APP}/api/export/${b.instituteId}`, {
    headers: { Cookie: owner.join('; ') },
  });
  check("export of another institute is refused", foreignExport.status === 403);
  const anonExport = await fetch(`${APP}/api/export/${a.instituteId}`);
  check('export without a session is refused', anonExport.status === 401);

  // ---------------------------------------------------------------- result
  process.stdout.write(`\n${pass} checks passed, ${failures.length} failed\n`);
  if (failures.length > 0) {
    process.stdout.write('\nFailures:\n');
    for (const f of failures) process.stdout.write(`  - ${f}\n`);
    process.exit(1);
  }
}

run().catch((err) => {
  process.stderr.write(`\nverification could not run: ${err.message}\n`);
  process.exit(2);
});
