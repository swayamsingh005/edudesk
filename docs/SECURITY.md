# EduDesk security model

EduDesk holds records about children belonging to institutes that compete with
each other. Two things therefore have to be true, and have to stay true when the
application code is wrong: **no institute can reach another institute's data**,
and **nobody inside an institute can reach more than their role allows**.

This document says how that is enforced, what was tested, and what is not
covered. It makes no claim of certified compliance and none of absolute
security.

---

## Where authorisation lives

**In the database, not in the pages.** Hiding a menu item is not security; a
request made directly against the API has to fail. Every access decision
resolves to one of the helper functions in `supabase/migrations/0007_security_helpers.sql`:

```
is_founder()                     a platform-level flag on the profile
has_membership(institute)        an ACTIVE row in institute_memberships
has_role(institute, role)        ... of a specific role
has_permission(institute, key)   role default, or an explicit grant
teaches_batch(institute, batch)  an assignment to that batch
teaches_batch_subject(...)       an assignment to that exact paper
teaches_student(institute, id)   through a batch the teacher is assigned to
is_parent_of(student)            a VERIFIED parent_student_link
has_support_access(inst, scope)  an unexpired, owner-granted support grant
institute_writable(institute)    the subscription gate
```

They are `SECURITY DEFINER`, so they can consult membership tables from inside a
policy without recursing into it, and `STABLE`, so PostgreSQL evaluates them once
per statement rather than once per row. Each one pins `search_path`, so a
user-created object cannot shadow a table they read.

**No function trusts anything the client sends.** There is no "institute id"
parameter that grants access, and no role in a request body. The only client
input is `auth.uid()`, which comes from the verified JWT.

### Four layers, deliberately overlapping

1. **Table privileges.** Every privilege is revoked from `anon` and
   `authenticated`, then re-granted deliberately — column by column where it
   matters. `profiles.is_founder` is in no `UPDATE` grant, so no user can
   promote themselves to founder even if a policy were wrong. `institutes`
   grants only branding columns; status, plan limits and fees change through
   audited RPCs.
2. **Row Level Security.** 74 policies across 36 tables. Every table has RLS
   enabled, and no table holding data is left without a policy — a table with
   RLS and no policy denies everyone, which is the safe default but a poor one
   to rely on by accident.
3. **Storage-layer integrity.** Tenant tables declare `UNIQUE (institute_id, id)`
   and child tables reference the *composite* key `(institute_id, parent_id)`.
   Attaching Institute A's student to Institute B's batch fails on the foreign
   key. This holds even for a connection that bypasses RLS entirely, and even
   if every policy were dropped.
4. **Triggers.** Rules a `CHECK` constraint cannot express: a mark may not exceed
   its paper's maximum; a result belongs only to a student enrolled in that
   examination's batch; an attendance record must match its session's institute
   and a student enrolled in its batch; `taken_by`, `marked_by`, `entered_by`,
   `finalised_by` and `published_by` are stamped from `auth.uid()` so attribution
   cannot be forged; a published examination's results are frozen; archiving a
   student ends their batch enrolment.

### Privileged writes have no policy at all

Memberships, roles, permissions, invitations, parent-child links and institute
status are not writable by any user through any policy. They are written only by
`SECURITY DEFINER` RPCs that check authority first and write an audit row. This
is why **no login screen in EduDesk lets anyone choose a role**: a role comes
from an invitation row in the database, and nowhere else.

An owner may widen a teacher's or parent's rights, but only from an allow-list
(`attendance.record`, `marks.enter`, `remark.write`, `batch.view`,
`exam.publish`, `child.view`). An owner cannot grant a teacher `fee.manage`, and
no institute-level account can grant anything platform-level.

---

## What the founder can and cannot see

Section 7 required that founder accounts have restricted access to children's
personal information. The founder role is policed for **business** data:
institutes, subscriptions, payments, leads, support tickets, the audit log, and
aggregate counts of students and teachers.

There is **no policy** granting a founder access to students, attendance,
examination results, teacher remarks or fees. Reaching any of those requires a
row in `support_access_grants` that:

- was created by that institute's own **owner** (the policy requires
  `granted_by = auth.uid()` and `is_owner(institute_id)`);
- names a **scope** — `students`, `attendance`, `examinations` — and opens only
  that scope;
- **expires**, with a ceiling of 14 days enforced by the insert policy;
- is **revocable** by the owner at any time;
- is **audited** on creation by a trigger.

A founder cannot create a grant for themselves: the insert policy requires
owner rights on the institute. Verified in `tests/security.spec.ts`.

---

## The public surface

An anonymous visitor has **no read privilege on any table**. The institute
website reads two views whose column lists are the allow-list:

- `v_public_sites` — slug, name, template, headline, tagline, about, colours,
  typeface, the contact details the owner chose to publish, and a
  `show_results` flag.
- `v_public_site_sections` — institute-authored sections only.

Both filter to `is_published` and `status = 'active'`. There is no join from
either view to a student, a mark, an attendance record or a fee.

The admission enquiry form is the only anonymous write in the system. Its policy
requires `source = 'website'` and a published site, and `anon` holds no `SELECT`
on that table, so the form cannot be used to read back who else enquired.

A new institute's website starts with **no contact details at all**. Earlier, the
founder's record of the owner's email was copied into the published page; that
was corrected in migration 0014, because nobody had asked for that address to be
public.

---

## Mandatory security scenarios (section 19)

All fifteen are automated in `tests/security.spec.ts`, as real statements sent to
PostgreSQL as a specific Supabase role carrying a specific JWT — never through
the interface. Twelve of them are repeated over HTTP against PostgREST in
`tests/rest-api.spec.ts`, and the role boundaries are checked again from outside
the running application in `scripts/verify-ui.mjs`.

| # | Scenario | Result | How it is enforced |
|---|---|---|---|
| 1 | A's owner cannot read B's records | pass | RLS; direct id lookups return nothing |
| 2 | A's owner cannot modify B's records | pass | `UPDATE`/`DELETE` affect 0 rows; `INSERT` raises 42501 |
| 3 | Teachers cannot access unassigned batches | pass | `teaches_batch` / `teaches_batch_subject` |
| 4 | Teachers cannot access financial records | pass | No teacher policy on fees, payments, expenses or subscriptions — including a salary row that names them |
| 5 | Parents cannot access unrelated students | pass | `is_parent_of`; a named classmate returns nothing |
| 6 | Parents cannot modify academic records | pass | No parent write policy anywhere |
| 7 | Changing an institute id grants nothing | pass | RLS plus composite foreign keys |
| 8 | Unauthenticated users read nothing | pass | 19 tables checked; `anon` privileges revoked |
| 9 | Expired invitations cannot be reused | pass | Expiry, single use, revocation and recipient binding, each tested separately |
| 10 | Revoked memberships lose access | pass | Helpers return false; assignments cleared; suspension behaves the same |
| 11 | Private files are not downloadable | pass | Private buckets; policies key off the institute id in the object path |
| 12 | Reports and exports do not cross institutes | pass | Export is owner-only and institute-scoped; the founder overview returns counts |
| 13 | Users cannot grant themselves privileges | pass | No DML policy; column grants; RPC allow-lists |
| 14 | Public websites expose no student data | pass | Two views with fixed columns; `anon` has no table reads |
| 15 | Ranks and averages reveal no underlying records | pass | Aggregates from a definer function; the ranking engine is not executable by any end-user role |

Beyond the fifteen: the audit log cannot be updated or deleted by any role
including the founder; audit detail is asserted never to contain a child's name;
invitation tokens are stored as 32-byte digests; a suspended institute keeps its
data and stays readable and exportable by its owner; a cancelled subscription
does not delete anything.

---

## Faults found by verification

Three real faults were found by testing layers above SQL. They are recorded as
migrations rather than edited into the originals, so an environment that already
ran the earlier migrations converges.

**1. Data export failed over the API** (`0014_fixes.sql`).
`export_institute_data` was declared `STABLE`. PostgREST runs a `STABLE` function
in a read-only transaction, and the function writes an audit row, so every export
over the HTTP API failed with `25006 cannot execute INSERT in a read-only
transaction`. Called directly in a read-write transaction — as the SQL tests did
— it worked. Fixed by making it `VOLATILE`: recording who exported every child's
record in an institute is exactly what an audit trail is for, so the audit was
kept and the volatility corrected.

**2. A new institute published the owner's private email** (`0014_fixes.sql`).
Described above.

**3. Archiving a student made examinations unpublishable** (`0015_archive_unenrols.sql`).
Setting a student to `archived` left `student_enrolments.is_active = true`, so the
archived child stayed in the batch roster. The roster then expected a mark for a
child who had left, and the publication guard — which rightly refuses to publish
an incomplete examination — blocked publication permanently. The institute's only
escape would have been to re-activate a student who was gone. Fixed with a
trigger, so it holds for every route that archives a student.

Each is now covered by a regression test.

---

## Known limitations

These are real and unresolved. None is hidden in the interface.

**Rate limiting is per server instance.** `src/lib/rate-limit.ts` counts in
memory. On Vercel, several serverless instances may serve requests concurrently,
so the effective limit is per instance and resets on cold start. It is a brake on
casual abuse from one address, not a defence against a distributed attack. It is
layered on protections that do not depend on it: Supabase Auth's own sign-in
throttling, single-use expiring invitation tokens, and RLS on every path.
Replacing it with a shared store (Vercel KV, Upstash, or a Postgres counter
table) changes no call site. A paid store was out of the Phase 1 budget.

**Multi-factor authentication is not enforced.** Section 12 asks for it on
privileged accounts. `profiles.mfa_enrolled` exists and Supabase Auth supports
MFA; enrolment and enforcement are not built. A compromised founder password is
currently enough to reach the platform's business data — though not, without an
owner's grant, any child's records.

**Backup restoration has not been rehearsed.** Supabase takes backups. A restore
has not been performed, so it cannot be described as verified.

**Ranks are computed live.** Archiving a student changes the rank list of an
examination they had already sat, because `app.exam_totals` builds its roster
from current active enrolments. Snapshotting results at publication would fix
this and is on the Phase 2 list.

**No penetration test and no legal review.** The fifteen scenarios are the ones
section 19 named, plus what emerged while building. They are not an adversarial
assessment by someone trying to break it. The privacy page, retention periods
and parental-consent workflow have not been reviewed by a lawyer.

**Storage policies are untested against live Supabase Storage.** Migration 0013
creates two private buckets and policies keyed on the institute id in the object
path. The policy predicates are tested, but no file has been uploaded to or
downloaded from a real bucket, because no upload interface exists yet.

**Audit coverage is partial.** Institute creation, invitations, membership
changes, permission changes, examination status changes, support grants, fee
payments, student creation and data exports are recorded. Ordinary edits — a
corrected phone number, say — are not.

**The verification harness must never be deployed.** `scripts/mock-supabase.mjs`
accepts any password for a known account. It exists so the interface can be
driven locally without a hosted Supabase project. Nothing under `src/` imports
it, and it is not referenced by the build.

---

## If you are reviewing this

The highest-value things to read, in order:

1. `supabase/migrations/0007_security_helpers.sql` — every access decision.
2. `supabase/migrations/0009_rls_policies.sql` — the grants and the 74 policies.
3. `tests/security.spec.ts` — the fifteen scenarios as executable statements.
4. `supabase/migrations/0011_rpc_onboarding.sql` — `accept_invitation`, the only
   path by which a membership is ever created.

To check a claim rather than take it on trust:
`npm run verify:all` (see [VERIFY.md](VERIFY.md)).
