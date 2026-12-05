import Link from 'next/link';
import { PublicShell } from '@/components/shell';
import { Badge } from '@/components/ui';

/** The EduDesk product site (application structure, component 1). */
export default function HomePage() {
  return (
    <PublicShell>
      {/* The hero leads with the day a coaching institute actually has:
          a register to mark, marks to enter, parents asking for results. */}
      <section className="border-b border-line bg-surface">
        <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="grid gap-10 lg:grid-cols-[1.15fr_1fr] lg:items-center">
            <div>
              <h1 className="max-w-xl text-[34px] leading-[1.12] font-semibold tracking-tight text-navy-900 sm:text-[42px]">
                Your coaching institute runs on registers, WhatsApp groups and a notebook of fees.
              </h1>
              <p className="mt-5 max-w-lg text-[16px] leading-relaxed text-muted">
                EduDesk replaces all three. Teachers mark attendance on their phones, marks become
                report cards with ranks, parents see only their own child, and your institute gets a
                website of its own.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href="/login"
                  className="rounded-[8px] bg-brand-600 px-5 py-2.5 text-[15px] font-medium text-white hover:bg-brand-700"
                >
                  Sign in to your institute
                </Link>
                <span className="text-[14px] text-muted">
                  ₹3,000 to set up, then ₹799 a month for the whole institute
                </span>
              </div>
            </div>

            {/* A sample of the one screen teachers use most. */}
            <div className="rounded-[12px] border border-line bg-canvas p-4 shadow-[var(--shadow-raised)]">
              <div className="flex items-baseline justify-between">
                <p className="text-[14px] font-semibold text-navy-900">Class 10 Morning</p>
                <p className="text-[12.5px] text-faint">Mathematics · Period 1</p>
              </div>
              <ul className="mt-3 space-y-1.5">
                {[
                  ['Aarav Joshi', 'Present'],
                  ['Diya Patil', 'Present'],
                  ['Kabir Rane', 'Leave'],
                  ['Meera Shinde', 'Absent'],
                ].map(([name, mark]) => (
                  <li
                    key={name}
                    className="flex items-center justify-between rounded-[8px] bg-surface px-3 py-2.5"
                  >
                    <span className="text-[14px] text-ink">{name}</span>
                    <Badge
                      tone={mark === 'Present' ? 'good' : mark === 'Leave' ? 'warn' : 'bad'}
                    >
                      {mark}
                    </Badge>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[12px] text-faint">
                One tap per student, then submit. Parents see their own child the same evening.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
        <h2 className="text-[22px] font-semibold tracking-tight text-navy-900">
          What each person sees when they sign in
        </h2>
        <p className="mt-2 max-w-2xl text-[15px] text-muted">
          One login for everybody. EduDesk works out who you are and shows you only what belongs to
          you — enforced in the database, not just hidden in the screen.
        </p>

        <div className="mt-8 divide-y divide-line border-y border-line">
          {[
            {
              who: 'Institute owner',
              sees: 'Students, teachers, batches, fees collected and pending, attendance averages, examination results, admission enquiries, and the institute’s website.',
            },
            {
              who: 'Teacher',
              sees: 'Only the batches and subjects assigned to them: the student list, the attendance register, and marks entry. No fees, no salaries, no other teacher’s batch.',
            },
            {
              who: 'Parent',
              sees: 'Only their own child: attendance, published marks with rank against the batch average, teacher remarks, fee status and receipts. Never a classmate’s record.',
            },
          ].map((row) => (
            <div key={row.who} className="grid gap-1.5 py-5 sm:grid-cols-[180px_1fr] sm:gap-6">
              <p className="text-[15px] font-semibold text-navy-900">{row.who}</p>
              <p className="text-[14.5px] leading-relaxed text-muted">{row.sees}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-line bg-surface">
        <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
          <h2 className="text-[22px] font-semibold tracking-tight text-navy-900">
            Every institute gets its own website
          </h2>
          <p className="mt-2 max-w-2xl text-[15px] text-muted">
            Choose one of four designs, add your photographs, courses and faculty, and publish.
            Admission enquiries from the site arrive in your dashboard. Nothing about a student ever
            appears on a public page.
          </p>
          <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Royal', 'Serif headings, gold rule, formal'],
              ['Modern', 'Generous space, one accent, plain'],
              ['Creative', 'Bold colour blocks, energetic'],
              ['Classic', 'Academic, dense, information first'],
            ].map(([name, note]) => (
              <div key={name} className="rounded-[12px] border border-line px-4 py-3.5">
                <p className="text-[14px] font-semibold text-navy-900">{name}</p>
                <p className="mt-0.5 text-[13px] text-muted">{note}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
