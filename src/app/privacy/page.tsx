import { PublicShell } from '@/components/shell';
import { Notice } from '@/components/ui';

export const metadata = { title: 'How EduDesk handles student data' };

/**
 * A plain-language account of what EduDesk stores and who can see it.
 * This is a statement of how the software behaves, not a legal document:
 * the wording deliberately avoids claiming compliance or certification.
 */
export default function PrivacyPage() {
  return (
    <PublicShell>
      <article className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-navy-900">
          How EduDesk handles student data
        </h1>
        <p className="mt-3 text-[15px] text-muted">
          EduDesk holds records about children. This page says what it keeps, who can see it, and
          what an institute can ask for.
        </p>

        <div className="mt-8">
          <Notice tone="warn">
            This is a description of how the software works. It is not legal advice, and EduDesk
            does not claim certified compliance with any particular regulation. An institute
            remains responsible for its own obligations to the families it serves.
          </Notice>
        </div>

        <div className="mt-8 space-y-7 text-[15px] leading-relaxed text-ink">
          <section>
            <h2 className="text-[18px] font-semibold text-navy-900">What is stored</h2>
            <p className="mt-2 text-muted">
              For each student: name, roll number, class, date of birth, guardian name and phone,
              school name, batch enrolment, attendance marks, examination marks, teacher remarks and
              fee records. EduDesk asks for nothing beyond what running an institute needs — no
              identity numbers, no biometrics, no photographs of children in Phase 1.
            </p>
          </section>

          <section>
            <h2 className="text-[18px] font-semibold text-navy-900">Who can see it</h2>
            <ul className="mt-2 space-y-2 text-muted">
              <li>
                <span className="font-medium text-ink">The institute owner</span> sees the records of
                their own institute, and nothing from any other institute.
              </li>
              <li>
                <span className="font-medium text-ink">A teacher</span> sees only the students in the
                batches and subjects assigned to them. Fees, salaries and other teachers&apos;
                batches are not available to a teacher account.
              </li>
              <li>
                <span className="font-medium text-ink">A parent</span> sees only the children
                verifiably linked to their account. A classmate&apos;s name, marks, attendance and
                fees are not available to a parent account.
              </li>
              <li>
                <span className="font-medium text-ink">EduDesk staff</span> see business information
                — institutes, subscriptions, payments and support tickets — and aggregate counts of
                students and teachers. They cannot read a child&apos;s records unless the
                institute&apos;s own owner grants time-limited access for a specific support issue,
                and every such grant is recorded in a log the owner can read.
              </li>
            </ul>
            <p className="mt-3 text-muted">
              These boundaries are enforced in the database with row-level security policies, not by
              hiding buttons in the interface. A request for someone else&apos;s data returns
              nothing even when it is made directly against the API.
            </p>
          </section>

          <section>
            <h2 className="text-[18px] font-semibold text-navy-900">What is never public</h2>
            <p className="mt-2 text-muted">
              An institute&apos;s public website shows only what the institute writes into it:
              courses, faculty, contact details and anything it chooses to publish. No student name,
              mark, attendance record or fee is readable by an anonymous visitor through any route.
              Results and achievements appear only if the institute switches that section on, and
              only the institute can judge whether it has the consent of the families named.
            </p>
          </section>

          <section>
            <h2 className="text-[18px] font-semibold text-navy-900">Keeping, exporting and deleting</h2>
            <p className="mt-2 text-muted">
              A student who leaves is archived rather than deleted, so attendance and examination
              history survives for the institute&apos;s retention period. An owner can export
              everything their institute holds as a single file at any time, including after a
              subscription lapses — an unpaid subscription makes a workspace read-only, it does not
              delete data. When an institute leaves EduDesk for good, deletion happens on terms
              agreed with that institute, after the export has been taken.
            </p>
          </section>

          <section>
            <h2 className="text-[18px] font-semibold text-navy-900">Accounts and passwords</h2>
            <p className="mt-2 text-muted">
              Accounts are created only from an invitation sent to a specific email address, and
              each invitation works once and expires. Nobody can choose their own role: the role
              comes from the invitation. Passwords are handled by Supabase Auth and never stored by
              EduDesk; invitation links are stored only as a one-way hash, so a copy of the database
              does not yield a usable link.
            </p>
          </section>

          <section>
            <h2 className="text-[18px] font-semibold text-navy-900">Questions and corrections</h2>
            <p className="mt-2 text-muted">
              A parent who wants a record corrected, exported or explained should contact their
              institute, which holds the relationship with the family and can make the change. An
              institute that needs help should raise a support request from its dashboard.
            </p>
          </section>
        </div>
      </article>
    </PublicShell>
  );
}
