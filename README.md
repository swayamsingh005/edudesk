# EduDesk — Phase 1

Multi-tenant SaaS for offline coaching institutes in India. One application and
one database serve every institute; each gets a private workspace, its own
owner, teacher and parent portals, and its own public website.

**This is Phase 1: the secure foundation plus one complete end-to-end flow.**
It is not deployed anywhere, and it has not accepted any real student data. What
is built and what is not is listed below, honestly — see
[Remaining work](#remaining-work).

---

## The flow that works end to end

Exactly the flow section 21 asked for, verified at four levels (see
[docs/TEST_RESULTS.md](docs/TEST_RESULTS.md)):

1. The founder creates an institute. EduDesk generates the institute code, the
   private workspace, the subscription record, the website and a single-use
   owner invitation.
2. The owner opens the invitation link, creates credentials, and lands in their
   own workspace. No code is written to onboard a customer.
3. The owner adds subjects, a batch and students, adds a teacher, assigns that
   teacher to a batch and subject, and invites the teacher and a parent.
4. The teacher signs in, sees only their assigned batch, marks attendance on
   their phone, and enters examination marks as a draft.
5. The owner finalises the marks and publishes the examination.
6. The parent signs in and sees their own child's attendance, subject-wise
   marks, percentage, rank in the batch and the batch average — and no other
   child's record anywhere.

A second institute exists throughout, and every isolation test runs against it.

---

## Technology

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Server Components, server actions) |
| Language | TypeScript, strict |
| Styling | Tailwind CSS v4 |
| Database | Supabase PostgreSQL, Row Level Security on all 36 tables |
| Auth | Supabase Auth |
| Charts | Recharts |
| Validation | Zod |
| Tests | Vitest against a real PostgreSQL 16 database |
| Hosting | Vercel (not yet deployed) |

No paid API or third-party service is used. Nothing has been purchased.

Next 16 was chosen over the 15.5 that `create-next-app` installs because that
version ships a PostCSS with four open advisories, one rated high. Current
dependency audit: **0 vulnerabilities**.

---

## Project structure

```
edudesk/
├── supabase/
│   ├── migrations/              15 ordered, versioned SQL migrations
│   │   ├── 0001_foundation.sql          extensions, app schema, enums
│   │   ├── 0002_core_identity.sql       profiles, institutes, memberships,
│   │   │                                invitations, support grants, audit log
│   │   ├── 0003_academics.sql           subjects, batches, students, teachers,
│   │   │                                parent links, enrolments, timetable
│   │   ├── 0004_attendance_exams.sql    attendance, examinations, results,
│   │   │                                remarks, marks-ceiling trigger
│   │   ├── 0005_fees_finance_admissions.sql
│   │   ├── 0006_platform_website.sql    subscriptions, leads, tickets, website
│   │   ├── 0007_security_helpers.sql    every access decision, in one place
│   │   ├── 0008_policy_helpers.sql      lookups that policies need
│   │   ├── 0009_rls_policies.sql        74 policies, grants, public views
│   │   ├── 0010_triggers.sql            provenance, publication guard, audit
│   │   ├── 0011_rpc_onboarding.sql      institute creation, invitations, roles
│   │   ├── 0012_rpc_academics.sql       attendance, marks, ranking, analytics
│   │   ├── 0013_storage_policies.sql    private buckets, tenant-scoped paths
│   │   ├── 0014_fixes.sql               two faults found by API verification
│   │   └── 0015_archive_unenrols.sql    a fault found by browser verification
│   └── local/
│       └── 00_auth_shim.sql     recreates Supabase's auth contract on plain
│                                PostgreSQL, so tests run the real migrations
├── src/
│   ├── app/
│   │   ├── page.tsx                     EduDesk product site
│   │   ├── login/ invite/ auth/reset/   one login for everyone; invitations
│   │   ├── dashboard/                   workspace switcher
│   │   ├── founder/                     overview, institutes, customers,
│   │   │                                finance, system (audit, tickets)
│   │   ├── owner/[instituteId]/         overview, students, teachers, batches,
│   │   │                                exams, fees, finance, admissions,
│   │   │                                website, settings
│   │   ├── teacher/[instituteId]/       today, attendance, marks, students
│   │   ├── parent/[instituteId]/        children, child detail, notices
│   │   ├── site/[slug]/                 the generated institute website
│   │   ├── api/export/[instituteId]/    owner data export
│   │   └── actions/                     server actions, grouped by role
│   ├── components/                      shared UI, attendance register,
│   │                                    marks entry, charts
│   ├── lib/
│   │   ├── supabase/                    server and browser clients (anon key
│   │   │                                only — no service-role client exists)
│   │   ├── auth.ts                      who the viewer is, from the database
│   │   ├── templates.ts                 the four website designs
│   │   └── rate-limit.ts                throttling, with its limits documented
│   └── middleware.ts                    session refresh, security headers
├── tests/
│   ├── harness.ts                       runs SQL as a given role with a given JWT
│   ├── seed.ts                          the Phase 1 flow, as the real actors
│   ├── e2e-flow.spec.ts                 what each role actually sees
│   ├── security.spec.ts                 the 15 mandatory scenarios
│   └── rest-api.spec.ts                 the app's queries over PostgREST
├── scripts/
│   ├── db-reset.sh                      rebuild the test database
│   ├── start-postgrest.sh               local REST API for verification
│   ├── mock-supabase.mjs                local auth endpoints (never deployed)
│   ├── verify-ui.mjs                    every page, as every role
│   ├── verify-flow.mjs                  the flow, clicked through in Chrome
│   └── verify-all.sh                    all layers, one command
└── docs/
    ├── SECURITY.md                      the security model and its limits
    ├── TEST_RESULTS.md                  what was run and what it found
    └── VERIFY.md                        how to reproduce every layer
```

---

## Setting up against Supabase

### 1. Create the project

Create a Supabase project, then from **Project settings → API** copy the project
URL and the **anon** key.

```bash
cp .env.example .env.local
# fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
```

The service-role key is not needed. EduDesk has no service-role client: every
query the application makes goes through Row Level Security.

### 2. Apply the migrations

With the Supabase CLI:

```bash
supabase link --project-ref <your-ref>
supabase db push
```

Or paste each file in `supabase/migrations/` into the SQL editor **in numerical
order**. They are idempotent, so re-running one is safe.

### 3. Create the founder account

The founder flag is a bootstrap fact, set once by an administrator with database
access. No application code path can set it — `is_founder` appears in no `UPDATE`
grant, so even a policy mistake could not let a user promote themselves.

Sign up through Supabase Auth (Authentication → Users → Add user), then run:

```sql
update public.profiles set is_founder = true where email = 'you@example.com';
```

### 4. Run it

```bash
npm install
npm run dev          # http://localhost:3000
```

Sign in as the founder, open **Institutes**, and create your first institute.
EduDesk gives you a single-use owner invitation link to send the customer.

### 5. Email

EduDesk does not send email in Phase 1 — that would mean a paid service. The
founder and owners copy invitation links and send them over WhatsApp or email
themselves. Supabase Auth's own built-in email handles password resets.

---

## Running the tests

The automated suites need PostgreSQL, not Supabase: `supabase/local/00_auth_shim.sql`
recreates the pieces of Supabase's contract that the migrations depend on
(`auth.users`, `auth.uid()`, the `anon` / `authenticated` / `service_role` roles
and their privileges), so the tests run the **production migrations and
production policies, unmodified**.

```bash
# a local PostgreSQL 16 on /tmp:5433 — see docs/VERIFY.md for one line to start it
npm test                 # migrations, the flow, and the 15 security scenarios
npm run verify:all       # all five verification layers
```

Full instructions, including the optional REST and browser layers, are in
[docs/VERIFY.md](docs/VERIFY.md).

---

## Test accounts

Created by `tests/seed.ts` in the local test database. All data is fictional.
Passwords are irrelevant locally — the verification harness accepts any password
for these accounts, and the harness is never deployed.

| Role | Email | Sees |
|---|---|---|
| Founder | `founder@edudesk.test` | Both institutes' business data; no child's records |
| Owner, Institute A | `owner.a@shiksha.test` | Shiksha Classes only |
| Teacher, Institute A | `teacher.a@shiksha.test` | Class 10 Morning, Maths and Science only |
| Parent, Institute A | `parent.a@shiksha.test` | Aarav Joshi only |
| Owner, Institute B | `owner.b@pragati.test` | Pragati Academy only |
| Teacher, Institute B | `teacher.b@pragati.test` | Class 12 Evening only |
| Parent, Institute B | `parent.b@pragati.test` | Ishaan Nair only |
| Unaffiliated | `nobody@elsewhere.test` | Nothing |

Institute A is seeded with four students whose marks produce a deliberate tie
(Aarav and Kabir both score 80) and one absence, so ranking edge cases are
exercised rather than assumed.

---

## What is built

### Security foundation
- 36 tables, Row Level Security enabled on every one, 74 policies. No table that
  holds data is left without a policy.
- Every access decision resolves to one of the helper functions in migration
  0007. Nothing trusts an institute id, a role or a user id sent by the client;
  the only client input is `auth.uid()`, from the verified JWT.
- Cross-institute relationships are impossible in the storage layer: child
  tables reference the composite key `(institute_id, parent_id)`, so attaching
  one institute's student to another's batch fails on the foreign key,
  independent of RLS and of application code.
- Memberships, roles, invitations and institute status are written only by
  `SECURITY DEFINER` RPCs that check authority and write an audit row. A user
  cannot grant themselves a role or join an institute.
- Invitations are single-use, expiring, bound to one email address, and stored
  only as a SHA-256 hash.
- `anon` has no read access to any table. The public website reads two views
  with a fixed column list; the enquiry form is the only anonymous write.
- The audit log is append-only: no `UPDATE` or `DELETE` policy exists for any
  end-user role.
- Founder accounts cannot read students, attendance, marks, remarks or fees.
  Reaching those requires an unexpired, owner-granted, scope-limited
  `support_access_grant`, which is itself audited.

### Founder dashboard
Platform overview with MRR, installation and subscription revenue, expenses and
operating surplus; aggregate student and teacher counts; institute creation and
lifecycle; manual payment recording with invoice numbers; a billing sweep that
moves subscriptions overdue → grace → suspended; sales pipeline; audit log;
support tickets; active support-access grants.

### Owner dashboard
Overview with students, teachers, batches, attendance percentage, fees collected
and pending; students with batch enrolment, archiving and restoring, and parent
invitations; teachers with assignments, per-teacher permissions and access
revocation; batches, subjects and a weekly timetable; examinations with papers,
marks progress per paper, approval, publication and reopening; fees with plans,
invoices, partial payments and receipts; finance with a six-month income and
expense comparison; admissions with follow-ups and conversion to a student;
website editing and publishing; settings with subscription state, support-access
grants, the activity log and data export.

### Teacher dashboard
Mobile-first. Today's classes with a marked / not-marked indicator; the
attendance register (everyone starts present, tap the exceptions, running tally,
notes on absence, re-submission updates the same session); marks entry with a
live maximum check, absence as a separate fact from a zero, draft and finalise
separated by permission; assigned students with attendance percentages and
remarks.

### Parent dashboard
Mobile-first. One card per linked child with attendance and fees due; per child:
attendance percentage and history, published subject-wise marks, total,
percentage, rank, batch average and highest total, performance trend across
examinations, teacher remarks, fee invoices and receipts, upcoming examinations
and the timetable.

### Website generator
Four designs — classic academic, royal and premium, modern and minimalist,
creative and energetic — rendered by one component from one database row, with
per-institute colours, typeface and content. Reachable at `/site/<slug>`.
Admission enquiries arrive in the owner's dashboard.

---

## Remaining work

Nothing below is half-built in the interface. Where a feature is absent, the
page says so.

### Before any real customer
- **Deploy and connect Supabase.** Nothing is deployed; approval is needed first.
- **Multi-factor authentication for privileged accounts.** `profiles.mfa_enrolled`
  exists and Supabase Auth supports MFA; it is not enrolled or enforced.
- **Shared rate limiting.** `src/lib/rate-limit.ts` counts in one server
  instance's memory, so on Vercel the limit is per instance. See
  [docs/SECURITY.md](docs/SECURITY.md#known-limitations).
- **Backup restoration test.** Supabase takes backups; a restore has not been
  rehearsed, so it cannot be called verified.
- **A legal review** of the privacy page, retention periods and parental consent.
  EduDesk is built with India's data protection requirements in mind; that is a
  design goal, not a compliance claim.

### Phase 2 and beyond
- Student import from Excel, and authorised student exports (CSV/XLSX).
- PDF report cards and fee receipts.
- Snapshotting ranks at publication. Ranks are computed live from the current
  roster, so archiving a student changes the rank list of an examination they
  had already sat.
- Photograph uploads for students and the website. Private buckets and their
  policies exist (migration 0013); the upload interface does not.
- Custom domains for institute websites. Subdomain or path routing only for now.
- Automated invitation email, when a sending service is affordable.
- Error monitoring and usage statistics beyond the counts on the System page.
- Admission enquiry → demo scheduling workflow.
- The Android application (Phase 6). The schema and RPCs are shared, so it
  connects to this backend unchanged.

### Deliberately excluded from V1
Student dashboard, recorded lectures, live classes, video hosting, course
marketplace, AI chatbot, biometric attendance, online examinations, per-institute
native apps, online tuition payment collection.

---

## Development rules followed

One codebase, no customer-specific branches, no hardcoded institute logic.
Secrets in environment variables; no service-role key in any client path.
Migrations versioned in the repository, including the two that record faults
found during verification. Fictional data throughout. Nothing deployed, nothing
purchased. `npm run typecheck`, `npx eslint .` and `npm test` are clean.
