#!/usr/bin/env node
/**
 * Clicks through the Phase 1 flow in a real browser.
 *
 * scripts/verify-ui.mjs checks what the server renders; this drives the
 * actual interface — typing into the sign-in form, tapping a student's
 * attendance button, pressing Submit — so the server actions, the
 * client components and the forms are exercised the way a teacher in a
 * coaching centre would exercise them.
 *
 * It needs the application running against the local Supabase stand-in
 * and a Chrome binary. See docs/VERIFY.md.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const APP = process.env.EDUDESK_APP_URL ?? 'http://localhost:3100';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const F = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'tests', 'fixtures', 'seed.json'), 'utf8'),
);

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

async function signIn(page, email) {
  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', 'verification-only');
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20000 }),
    page.click('button[type="submit"]:has-text("Sign in")'),
  ]);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  process.stdout.write(`Driving ${APP} in Chrome\n`);

  /* ----------------------------------------------------------------
     Teacher: mark attendance by tapping, then submit.
     ---------------------------------------------------------------- */
  section('Teacher marks attendance through the interface');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await signIn(page, 'teacher.a@shiksha.test');
    check('teacher lands in their own workspace', page.url().includes(`/teacher/${F.a.instituteId}`));

    await page.goto(`${APP}/teacher/${F.a.instituteId}/attendance`, { waitUntil: 'domcontentloaded' });
    const rows = await page.locator('input[name^="mark_"]').count();
    check('register renders one row per enrolled student', rows === 4, `found ${rows}`);

    // Tap "A" (absent) for the first student and "L" (leave) for the second.
    const first = F.a.students[0].id;
    const second = F.a.students[1].id;
    await page.locator(`input[name="radio_${first}"][value="absent"]`).check({ force: true });
    await page.locator(`input[name="radio_${second}"][value="leave"]`).check({ force: true });

    check(
      'tapping Absent updates the hidden value the form submits',
      (await page.locator(`input[name="mark_${first}"]`).inputValue()) === 'absent',
    );
    check(
      'a non-present mark reveals its note field',
      await page.locator(`input[name="remark_${first}"]`).isVisible(),
    );
    const tally = await page.locator('text=/2 present/').count();
    check('the running tally updates as marks change', tally > 0);

    await page.fill(`input[name="remark_${first}"]`, 'Unwell, parent informed');
    await page.click('button[type="submit"]:has-text("Submit attendance")');
    await page.waitForSelector('text=/Attendance saved for/', { timeout: 20000 });
    const confirmation = await page.locator('text=/Attendance saved for/').first().innerText();
    check('submitting saves and confirms', /Attendance saved for 4 students/.test(confirmation), confirmation);
    check('the confirmation reports the present count', /2 present/.test(confirmation), confirmation);
    check('no client-side errors on the register', errors.length === 0, errors.join('; '));

    // Reload: the saved marks come back, and re-submitting updates the
    // same session rather than creating a second one.
    await page.reload({ waitUntil: 'domcontentloaded' });
    check(
      'the saved absence is shown again after a reload',
      (await page.locator(`input[name="mark_${first}"]`).inputValue()) === 'absent',
    );
    check(
      'the page says attendance was already taken',
      await page.locator('text=/Attendance was already taken/').isVisible(),
    );

    await ctx.close();
  }

  /* ----------------------------------------------------------------
     Teacher: enter marks on the open examination, as a draft.
     ---------------------------------------------------------------- */
  section('Teacher enters marks through the interface');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await signIn(page, 'teacher.a@shiksha.test');
    await page.goto(`${APP}/teacher/${F.a.instituteId}/marks`, { waitUntil: 'domcontentloaded' });

    const boxes = await page.locator('input[name^="marks_"]').count();
    check('marks page renders a box per student', boxes === 4, `found ${boxes}`);

    // A mark above the paper maximum is refused by the database.
    await page.fill(`input[name="marks_${F.a.students[0].id}"]`, '99');
    check(
      'a mark above the maximum is flagged in the interface',
      await page.locator('text=/above the maximum/').isVisible(),
    );
    await page.click('button[type="submit"]:has-text("Save as draft")');
    await page.waitForSelector('text=/outside the range/', { timeout: 20000 });
    check('the server refuses a mark above the maximum', true);

    // Now a valid set, with one student absent.
    await page.reload({ waitUntil: 'domcontentloaded' });
    const values = [41, 38, 45];
    for (const [i, student] of F.a.students.slice(0, 3).entries()) {
      await page.fill(`input[name="marks_${student.id}"]`, String(values[i]));
    }
    await page.locator(`input[name="absent_${F.a.students[3].id}"]`).check({ force: true });
    check(
      'ticking Absent empties and disables that mark box',
      await page.locator(`input[name="marks_${F.a.students[3].id}"]`).isDisabled(),
    );

    await page.click('button[type="submit"]:has-text("Save as draft")');
    await page.waitForSelector('text=/saved as a draft/', { timeout: 20000 });
    const saved = await page.locator('text=/saved as a draft/').first().innerText();
    check('a draft save is confirmed', /4 marks saved as a draft/.test(saved), saved);
    check('the draft is not visible to parents yet', /Nothing is visible to parents/.test(saved));
    check('no client-side errors on marks entry', errors.length === 0, errors.join('; '));

    // This teacher has no exam.publish permission, so finalising is absent.
    check(
      'a teacher without permission is not offered Finalise',
      (await page.locator('button:has-text("Finalise these marks")').count()) === 0,
    );

    await ctx.close();
  }

  /* ----------------------------------------------------------------
     Owner: add a student, create an exam, finalise and publish.
     ---------------------------------------------------------------- */
  section('Owner runs the institute through the interface');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await signIn(page, 'owner.a@shiksha.test');
    check('owner lands in their own workspace', page.url().includes(`/owner/${F.a.instituteId}`));

    // Add a student and enrol them in one step. The name and roll number
    // carry a timestamp so the script can be run repeatedly against the
    // same database without colliding with its own earlier runs.
    const stamp = Date.now().toString().slice(-6);
    const newName = `Rhea Verification ${stamp}`;
    const newRoll = `V-${stamp}`;
    const newRow = () => page.locator(`tr:has-text("${newName}")`);

    await page.goto(`${APP}/owner/${F.a.instituteId}/students`, { waitUntil: 'domcontentloaded' });
    const addForm = page.locator('form:has(input[name="full_name"])').first();
    await addForm.locator('input[name="full_name"]').fill(newName);
    await addForm.locator('input[name="roll_no"]').fill(newRoll);
    await addForm.locator('select[name="batch_id"]').selectOption({ label: 'Class 10 Morning' });
    await addForm.locator('button[type="submit"]').click();
    await page.waitForSelector(`text=/${newName} added/`, { timeout: 20000 });
    check('adding a student works and is confirmed', true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    check('the new student appears in the list', await newRow().first().isVisible());
    check(
      'the new student shows their batch, not "Not enrolled"',
      await newRow().locator('text=Class 10 Morning').first().isVisible(),
    );

    // The same roll number a second time is refused, in plain language.
    const dupForm = page.locator('form:has(input[name="full_name"])').first();
    await dupForm.locator('input[name="full_name"]').fill(`Duplicate Roll ${stamp}`);
    await dupForm.locator('input[name="roll_no"]').fill(newRoll);
    await dupForm.locator('button[type="submit"]').click();
    await page.waitForSelector('text=/already exists/', { timeout: 20000 });
    check('a duplicate roll number is refused in plain language', true);

    // Archive the student, then restore them — the confirmation dialog
    // promises archiving is reversible, so check that it is.
    page.once('dialog', (d) => d.accept());
    await newRow().locator('button:has-text("Archive")').click();
    await page.waitForSelector(`tr:has-text("${newName}") >> text=Archived`, { timeout: 20000 });
    check('archiving marks the row archived rather than deleting it', true);
    check(
      'an archived student can be restored from the same page',
      (await newRow().locator('button:has-text("Restore")').count()) === 1,
    );

    await newRow().locator('button:has-text("Restore")').click();
    await page.waitForTimeout(1200);
    await page.reload({ waitUntil: 'domcontentloaded' });
    check(
      'the restored student is active again',
      (await newRow().locator('text=Archived').count()) === 0,
    );

    // Leave the student archived so the other suites' counts hold.
    page.once('dialog', (d) => d.accept());
    await newRow().locator('button:has-text("Archive")').click();
    await page.waitForSelector(`tr:has-text("${newName}") >> text=Archived`, { timeout: 20000 });

    // Examination approval. The page offers exactly one of the two
    // transitions depending on where the examination currently is, so
    // this exercises both from whichever state it finds — and leaves it
    // published, which is the state the other suites expect.
    await page.goto(`${APP}/owner/${F.a.instituteId}/exams/${F.a.examId}`, {
      waitUntil: 'domcontentloaded',
    });
    check('the batch report shows a rank of 1st', await page.locator('text=1st').first().isVisible());

    const reopenBtn = page.locator('button:has-text("Reopen for correction")');
    const publishBtn = page.locator('button:has-text("Publish results")');
    const startedPublished = (await reopenBtn.count()) === 1;
    check(
      'exactly one of Publish or Reopen is offered, never both',
      (await reopenBtn.count()) + (await publishBtn.count()) === 1,
    );

    if (startedPublished) {
      page.once('dialog', (d) => d.accept());
      await reopenBtn.click();
      await page.waitForSelector('button:has-text("Publish results")', { timeout: 20000 });
      check('reopening moves the examination back for correction', true);
      check(
        'a reopened examination is no longer shown as published',
        (await page.locator('text=These results are published').count()) === 0,
      );
    }

    page.once('dialog', (d) => d.accept());
    await page.locator('button:has-text("Publish results")').click();
    await page.waitForSelector('button:has-text("Reopen for correction")', { timeout: 20000 });
    check('publishing succeeds and the page flips to the published state', true);
    check(
      'the page states that parents can now see their own child',
      await page.locator('text=/These results are published/').isVisible(),
    );

    check('no client-side errors in the owner dashboard', errors.length === 0, errors.join('; '));

    await ctx.close();
  }

  /* ----------------------------------------------------------------
     Parent: read the child's record, and only that child's.
     ---------------------------------------------------------------- */
  section('Parent reads their own child through the interface');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await signIn(page, 'parent.a@shiksha.test');
    check('parent lands in their own workspace', page.url().includes(`/parent/${F.a.instituteId}`));

    const cards = await page.locator('a[href*="/child/"]').count();
    check('parent sees exactly one child', cards === 1, `found ${cards}`);

    await page.click('a[href*="/child/"]');
    await page.waitForSelector('text=/Attendance this month/', { timeout: 20000 });
    check('the child page opens', page.url().includes(`/child/${F.a.linkedStudentId}`));
    check('shows the published rank', await page.locator('text=2nd').first().isVisible());
    check('shows the batch average', await page.locator('text=/Batch average/').isVisible());
    check(
      'shows subject-wise marks',
      (await page.locator('text=Mathematics').count()) > 0 &&
        (await page.locator('text=Science').count()) > 0,
    );

    const body = await page.locator('body').innerText();
    for (const s of F.a.students.filter((x) => x.id !== F.a.linkedStudentId)) {
      check(`child page never shows "${s.name}"`, !body.includes(s.name));
    }
    check('no client-side errors in the parent dashboard', errors.length === 0, errors.join('; '));

    // Typing a classmate's id into the address bar gets nowhere.
    const classmate = F.a.students.find((s) => s.id !== F.a.linkedStudentId);
    const res = await page.goto(`${APP}/parent/${F.a.instituteId}/child/${classmate.id}`, {
      waitUntil: 'domcontentloaded',
    });
    check("a classmate's page is not found", res.status() === 404, `status ${res.status()}`);
    check(
      "a classmate's name is not leaked on the 404",
      !(await page.locator('body').innerText()).includes(classmate.name),
    );

    await ctx.close();
  }

  /* ----------------------------------------------------------------
     Public site: the enquiry form reaches the owner's dashboard.
     ---------------------------------------------------------------- */
  section('Public enquiry form reaches the owner');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`${APP}/site/${F.a.slug}`, { waitUntil: 'domcontentloaded' });
    check('the institute website loads for an anonymous visitor', page.url().includes(F.a.slug));

    const marker = `Verification Child ${Date.now()}`;
    await page.fill('input[name="student_name"]', marker);
    await page.fill('input[name="guardian_name"]', 'Verification Parent');
    await page.fill('input[name="phone"]', '+91 90000 33333');
    await page.fill('input[name="class_level"]', 'Class 9');
    await page.click('button[type="submit"]:has-text("Send enquiry")');
    await page.waitForSelector('text=/the institute has your enquiry/i', { timeout: 20000 });
    check('the enquiry is accepted and confirmed', true);
    check('no client-side errors on the public site', errors.length === 0, errors.join('; '));

    // The same browser, now signed in as the owner, sees it arrive.
    await signIn(page, 'owner.a@shiksha.test');
    await page.goto(`${APP}/owner/${F.a.instituteId}/admissions`, { waitUntil: 'domcontentloaded' });
    check('the enquiry arrives in the owner dashboard', await page.locator(`text=${marker}`).first().isVisible());
    check('it is labelled as coming from the website', await page.locator('text=Website').first().isVisible());

    await ctx.close();
  }

  process.stdout.write(`\n${pass} checks passed, ${failures.length} failed\n`);
  if (failures.length > 0) {
    process.stdout.write('\nFailures:\n');
    for (const f of failures) process.stdout.write(`  - ${f}\n`);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
