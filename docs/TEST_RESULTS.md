# Phase 1 test results

Run from a freshly built database with `npm run verify:all` on PostgreSQL 16.15,
Node 22, Next 16.5.0.

```
=== 1 & 2. Migrations and SQL suites ===
  Test Files  3 passed (3)
       Tests  117 passed (117)

=== 3. REST API ===
  PostgREST reachable — 14 of the 117 above ran over HTTP

=== 4. Pages, as every role ===
  110 checks passed, 0 failed

=== 5. The flow, in a browser ===
  50 checks passed, 0 failed

All verification layers that ran reported success.
```

**277 checks in total.** The command and its prerequisites are in
[VERIFY.md](VERIFY.md).

---

## Why five layers

Each layer caught something the one below it could not.

| Layer | What it proves | What it cannot see |
|---|---|---|
| 1. Migrations | 15 migrations apply to an empty database in order | nothing about behaviour |
| 2. SQL (103 tests) | policies, constraints, triggers, ranking arithmetic | how the API or the pages behave |
| 3. REST (14 tests) | the app's own queries over PostgREST with signed JWTs | whether a page renders them |
| 4. Pages (110 checks) | every route, as every role, over HTTP | whether buttons work |
| 5. Browser (50 checks) | typing, tapping and submitting in Chrome | — |

Layers 3 and 5 each found a fault that layers 1 and 2 passed cleanly. That is the
case for having them, and the reason the Phase 1 report does not stop at the SQL
tests.

---

## Layer 2 — SQL suites

Run as a specific Supabase role carrying a specific JWT, against the real
migrations and real policies, inside transactions that roll back. The Supabase
auth contract is recreated locally by `supabase/local/00_auth_shim.sql` — the
policies themselves are not modified for testing.

### `tests/e2e-flow.spec.ts` — 25 tests

The Phase 1 flow and what each role actually sees.

- **Onboarding** — the founder sees two active institutes with ₹1,598 MRR,
  ₹6,000 installation revenue and the correct operating surplus; aggregate
  student and teacher counts only; the owner lands in exactly one authorised
  workspace; the owner invitation is marked accepted once.
- **Teacher workflow** — only the assigned batch and its four students;
  attendance stored once per student per class session; a duplicate session for
  the same date and period raises `23505`; a mark above the paper maximum is
  refused through the RPC *and* through a direct `INSERT` (the trigger, not just
  the function); a teacher without `exam.publish` cannot finalise; granted the
  permission by the owner, they can; an incomplete examination cannot be
  published; a published examination's results are frozen.
- **Ranking** — dense ranks, so the tie at 80 gives Aarav and Kabir both 2nd and
  the next distinct total is 3rd rather than 4th; an absent paper counts as zero
  but still ranks the student; percentages computed from the paper maximums.
- **Parent dashboard** — their own child's published marks (80/100), rank (2nd),
  batch size (4) and batch average (72.25); 100% attendance for the month;
  exactly one child, one child's attendance rows, one child's results; the fee
  invoice showing `partially_paid` with ₹1,000 received; a reopened examination
  disappears from the parent's view again.
- **Owner dashboard** — the overview reports this institute only: 4 students,
  1 teacher, 1 batch, ₹1,000 collected, ₹500 pending; export returns 4 students
  and 8 results.
- **Archiving** — ends the student's batch enrolment so they stop blocking
  examinations, and restoring does not silently re-enrol them.

### `tests/security.spec.ts` — 78 tests

The fifteen mandatory scenarios of section 19, plus the audit, founder-scope and
subscription-lifecycle requirements. The scenario-by-scenario table is in
[SECURITY.md](SECURITY.md#mandatory-security-scenarios-section-19).

Worth singling out:

- A teacher cannot read a **salary expense that names them** — the owner who
  recorded it sees 1 row, the teacher sees 0.
- Enrolling Institute A's student into Institute B's batch fails with
  `23503 foreign_key_violation`, not an RLS denial: the relationship is
  impossible in the storage layer.
- Invitation handling is tested as four separate failures — expired, already
  used, revoked, wrong recipient — each confirming **no membership is created**.
  Simulating expiry required shifting the whole window into the past, because
  the `invitations_expiry_future` constraint refuses to let an expiry be
  backdated even with direct database access.
- A founder **cannot create a support grant for themselves** (`42501`), cannot
  grant one lasting over 14 days, and cannot grant access to an institute they
  do not own.
- An owner-granted `students` scope opens students (4 rows) and **not**
  attendance or results (0 rows each) — the scope is honoured per table.
- A revoked grant and an expired grant each open nothing.
- The audit log cannot be updated or deleted by the founder, an owner, a teacher
  or a parent. Audit detail is asserted never to contain any seeded child's name.
- A suspended institute keeps all 4 students, stays readable and exportable by
  its owner, and refuses new students and batches. A cancelled subscription
  deletes nothing.

### `tests/rest-api.spec.ts` — 14 tests

The exact query chains from `src/app`, issued through `PostgrestClient` — the
query builder `@supabase/supabase-js` uses underneath — against a real PostgREST
with signed HS256 JWTs. A column renamed in a migration, an RPC argument
renamed, or a policy that silently filters a page's rows fails here.

Covers the owner dashboard and students page queries; the batch report RPC;
teacher scoping; a full attendance submission and a re-submission that updates
rather than duplicates; marks entry including the refusal above maximum; the
parent dashboard including `student_attendance_history`'s column names; a
parent's attempt to reach a classmate; cross-institute reads; founder scope;
the two public views and the single anonymous write; and confirmation that the
internal ranking engine and the privileged RPCs are not callable.

---

## Layer 4 — every page, as every role

`scripts/verify-ui.mjs`, 110 checks against the running application over HTTP.
It signs in through the local auth stand-in, builds the session cookie the way
`@supabase/ssr` does, and asserts on the served HTML.

- **Public pages** render; the institute website shows institute-authored
  content and **none of the four students' names**; it does not publish the
  owner's private email; an unknown slug is 404.
- **Private pages refuse an anonymous visitor** — `/founder`, `/owner/…`,
  `/teacher/…`, `/parent/…` all redirect to sign-in with a **zero-byte body**.
- **Founder** — overview shows ₹1,598 MRR and the institute list; the institutes
  page shows `EDU-0001`; institute detail shows onboarding progress and payment
  history. Every founder page is asserted **not** to contain any of the six
  students' names.
- **Owner** — ten pages render with real data: four students, ₹1,000 collected,
  the examination, the batch enrolment, the teacher and their Mathematics
  assignment, a rank of 1st, two rows at 2nd, the published state. Opening
  Institute B's pages redirects away, and B's examination renders none of B's
  students inside A's workspace.
- **Teacher** — the register lists every student and offers a submit button; the
  marks page offers a draft save. `/owner/…`, `/owner/…/finance`, another
  institute and `/founder` all redirect away.
- **Parent** — one child; the child page shows the attendance percentage, the
  total of 80, the rank of 2nd, the batch average, both subjects and the fee
  receipt, and contains **no classmate's name or roll number**. A classmate's
  URL is 404 and leaks no name. Every other role's area redirects away.
- **Export** — the owner's export succeeds with 4 students, all of this
  institute; another institute's export is 403; without a session it is 401 JSON
  rather than an HTML redirect.

---

## Layer 5 — the flow in a browser

`scripts/verify-flow.mjs`, 50 checks driving Chrome 158 with `playwright-core`.
This is the only layer that exercises the server actions and client components:
the forms are filled in and the buttons are pressed.

- **Teacher, on a 390px viewport** — the register renders one row per student;
  tapping **A** updates the hidden value the form submits; a non-present mark
  reveals its note field; the running tally updates to "2 present"; submitting
  saves and confirms "Attendance saved for 4 students"; after a reload the saved
  absence is shown again and the page says attendance was already taken. No
  client-side errors.
- **Teacher, marks** — a box per student; typing 99 against a maximum of 50 is
  flagged in the interface *and* refused by the server; ticking Absent empties
  and disables that box; a draft save confirms 4 marks and states that nothing
  is visible to parents; a teacher without `exam.publish` is **not offered**
  Finalise.
- **Owner** — adding a student with a batch works and the row shows the batch
  rather than "Not enrolled"; the same roll number again is refused with
  "already exists" rather than a database error; archiving marks the row
  archived, offers Restore, and restoring works; exactly one of Publish or
  Reopen is offered, never both; reopening and publishing each flip the page to
  the other state. No client-side errors.
- **Parent** — exactly one child card; the child page shows the rank, the batch
  average and both subjects, and **never** a classmate's name; a classmate's URL
  is 404 and leaks nothing.
- **Public enquiry** — an anonymous visitor submits the form on the institute
  website, is thanked, and the enquiry then appears in the owner's Admissions
  page labelled as coming from the website. The whole loop, in one browser
  session.

---

## Static checks

```
npx tsc --noEmit     0 errors
npx eslint .         0 errors, 0 warnings
npm run build        33 routes, compiled successfully
npm audit            0 vulnerabilities
```

The ESLint configuration was rewritten as a flat config: the `FlatCompat` shim
that `create-next-app` generates cannot serialise the Next plugin under ESLint 9,
so linting failed to run at all.

---

## What these results do not show

- **No deployment.** Nothing has been deployed, so nothing is verified against
  hosted Supabase, Vercel's runtime, or real network conditions. Layer 3 runs
  the same PostgREST that Supabase runs, and layers 4 and 5 run the same Next
  build, but auth is a local stand-in and Storage is absent.
- **No real Supabase Storage.** Migration 0013's policy predicates are tested;
  no file has been uploaded or downloaded.
- **No MFA, no restore drill, no penetration test, no legal review.** See
  [SECURITY.md](SECURITY.md#known-limitations).
- **No load testing.** The database has four students in one institute. Indexes
  exist on every tenant key and every hot path, but nothing has been measured at
  the scale of thousands of institutes.
- **Browser coverage is Chrome only**, at two viewport sizes.
