import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, Field, Input, Select, StatTile, Notice,
  EmptyState, statusTone,
} from '@/components/ui';
import { ActionForm, ConfirmForm, Submit } from '@/components/action-form';
import {
  inviteOwnerAction, setInstituteStatusAction, recordPaymentAction,
} from '@/app/actions/founder';
import { rupees, longDate, label } from '@/lib/format';

export const metadata = { title: 'Institute' };

const ONBOARDING_STEPS = [
  'Institute created',
  'Owner invitation sent',
  'Owner activated their account',
];

export default async function InstituteDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await supabaseServer();

  const [
    { data: institute },
    { data: subscription },
    { data: payments },
    { data: invitations },
    { data: memberships },
    { data: tickets },
  ] = await Promise.all([
    supabase.from('institutes').select('*').eq('id', id).maybeSingle(),
    supabase.from('subscriptions').select('*').eq('institute_id', id).maybeSingle(),
    supabase
      .from('subscription_payments')
      .select('invoice_no, kind, amount_paise, paid_on, method, reference_no, period_end')
      .eq('institute_id', id)
      .order('paid_on', { ascending: false }),
    supabase
      .from('invitations')
      .select('id, email, role, expires_at, accepted_at, revoked_at, attempt_count')
      .eq('institute_id', id)
      .order('created_at', { ascending: false }),
    supabase
      .from('institute_memberships')
      .select('user_id, role, status, activated_at')
      .eq('institute_id', id),
    supabase
      .from('support_tickets')
      .select('id, subject, status, priority, created_at')
      .eq('institute_id', id)
      .order('created_at', { ascending: false })
      .limit(5),
  ]);

  if (!institute) notFound();

  const inst = institute as {
    id: string; code: string; name: string; slug: string; status: string;
    owner_name: string | null; owner_email: string | null; owner_phone: string | null;
    city: string | null; state: string | null; website_template: string;
    onboarding_step: number; created_at: string; activated_at: string | null;
    max_students: number; max_teachers: number;
  };
  const sub = subscription as {
    status: string; monthly_fee_paise: number; setup_fee_paise: number;
    setup_fee_paid_on: string | null; started_on: string | null;
    current_period_end: string | null; grace_days: number;
  } | null;

  const paid = ((payments ?? []) as { amount_paise: number }[]).reduce(
    (sum, p) => sum + Number(p.amount_paise),
    0,
  );
  const ownerActivated = ((memberships ?? []) as { role: string; status: string }[]).some(
    (m) => m.role === 'owner' && m.status === 'active',
  );
  const step = ownerActivated ? 3 : inst.onboarding_step >= 2 ? 2 : 1;

  return (
    <>
      <PageHead
        title={inst.name}
        description={`${inst.code} · ${inst.city ?? 'City not set'}${inst.state ? `, ${inst.state}` : ''}`}
        actions={
          <>
            <Badge tone={statusTone(inst.status)}>{label(inst.status)}</Badge>
            <Link
              href={`/site/${inst.slug}`}
              className="rounded-[8px] border border-line bg-surface px-3 py-1.5 text-[13.5px] font-medium text-ink hover:bg-canvas"
            >
              View website
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Subscription" value={label(sub?.status)} sub={`${rupees(sub?.monthly_fee_paise ?? 79900)}/month`} />
        <StatTile label="Received to date" value={rupees(paid)} sub={`${payments?.length ?? 0} payments`} />
        <StatTile label="Renews on" value={longDate(sub?.current_period_end)} sub={`${sub?.grace_days ?? 7} day grace period`} />
        <StatTile label="Plan limits" value={`${inst.max_students} / ${inst.max_teachers}`} sub="Students / teachers" />
      </div>

      {/* Onboarding progress: a sequence, so it is numbered. */}
      <Panel className="mt-5" title="Onboarding progress">
        <ol className="divide-y divide-line-soft">
          {ONBOARDING_STEPS.map((text, i) => {
            const n = i + 1;
            const done = n <= step;
            return (
              <li key={text} className="flex items-center gap-3 px-5 py-3">
                <span
                  className={`tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                    done ? 'bg-good-50 text-good-700' : 'bg-line-soft text-faint'
                  }`}
                >
                  {n}
                </span>
                <span className={`text-[14px] ${done ? 'text-ink' : 'text-faint'}`}>{text}</span>
                {n === 3 && done && (
                  <span className="ml-auto text-[12.5px] text-faint">
                    {longDate(inst.activated_at)}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        {!ownerActivated && (
          <div className="border-t border-line-soft p-5">
            <Notice tone="warn">
              The owner has not activated their account yet. Until they do, the workspace has no
              administrator and nothing can be added to it.
            </Notice>
          </div>
        )}
      </Panel>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel title="Owner contact" description="Business contact details for this customer.">
          <dl className="divide-y divide-line-soft">
            {[
              ['Name', inst.owner_name ?? '—'],
              ['Email', inst.owner_email ?? '—'],
              ['Phone', inst.owner_phone ?? '—'],
              ['Website address', `/site/${inst.slug}`],
              ['Design', label(inst.website_template)],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 px-5 py-2.5">
                <dt className="text-[13.5px] text-muted">{k}</dt>
                <dd className="text-right text-[13.5px] font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel
          title="Resend the owner invitation"
          description="Issues a fresh single-use link and cancels any earlier one for that address."
        >
          <div className="p-5">
            <ActionForm action={inviteOwnerAction}>
              <input type="hidden" name="institute_id" value={inst.id} />
              <Field label="Owner's email">
                <Input name="email" type="email" required defaultValue={inst.owner_email ?? ''} />
              </Field>
              <Submit variant="secondary" pendingLabel="Creating link…">
                Create invitation link
              </Submit>
            </ActionForm>
          </div>
        </Panel>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel title="Record a payment" description="Manual confirmation of money received offline.">
          <div className="p-5">
            <ActionForm action={recordPaymentAction} resetOnSuccess>
              <input type="hidden" name="institute_id" value={inst.id} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Payment for">
                  <Select name="kind" defaultValue="monthly">
                    <option value="monthly">Monthly subscription</option>
                    <option value="installation">Installation charge</option>
                    <option value="adjustment">Adjustment</option>
                  </Select>
                </Field>
                <Field label="Amount received (₹)">
                  <Input name="amount" type="number" min="1" step="0.01" required defaultValue="799" />
                </Field>
                <Field label="Months covered">
                  <Input name="months" type="number" min="1" max="24" defaultValue="1" />
                </Field>
                <Field label="Method">
                  <Select name="method" defaultValue="upi">
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank transfer</option>
                    <option value="cash">Cash</option>
                    <option value="cheque">Cheque</option>
                  </Select>
                </Field>
              </div>
              <Field label="Reference number">
                <Input name="reference" placeholder="UPI-123456789" />
              </Field>
              <Submit pendingLabel="Recording…">Record payment</Submit>
            </ActionForm>
          </div>
        </Panel>

        <Panel
          title="Subscription and account lifecycle"
          description="Suspension restricts access. It never deletes the institute's data."
        >
          <div className="space-y-3 p-5">
            {(
              [
                ['active', 'Activate institute', 'secondary'],
                ['suspended', 'Suspend for non-payment', 'secondary'],
                ['cancelled', 'Cancel subscription', 'danger'],
              ] as const
            ).map(([status, text, variant]) => (
              <ConfirmForm
                key={status}
                action={setInstituteStatusAction}
                message={
                  status === 'cancelled'
                    ? `Cancel ${inst.name}'s subscription? Access becomes read-only. Their data is kept so they can export it.`
                    : status === 'suspended'
                      ? `Suspend ${inst.name}? Teachers and parents keep read access, and nothing is deleted.`
                      : `Activate ${inst.name}?`
                }
              >
                <input type="hidden" name="institute_id" value={inst.id} />
                <input type="hidden" name="status" value={status} />
                <input
                  type="hidden"
                  name="reason"
                  value={status === 'cancelled' ? 'Cancelled by founder' : ''}
                />
                <Submit variant={variant} size="sm" pendingLabel="Updating…">
                  {text}
                </Submit>
              </ConfirmForm>
            ))}
            <p className="text-[12.5px] text-faint">
              An expired subscription moves to overdue, then a grace period, then suspension. Data
              is retained throughout and the owner can export it at any point.
            </p>
          </div>
        </Panel>
      </div>

      <Panel className="mt-5" title="Payment history">
        {payments && payments.length > 0 ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>Invoice</Th>
                <Th>For</Th>
                <Th align="right">Amount</Th>
                <Th>Received</Th>
                <Th>Method</Th>
                <Th>Covers until</Th>
              </tr>
            </thead>
            <tbody>
              {(payments as {
                invoice_no: string; kind: string; amount_paise: number; paid_on: string;
                method: string; period_end: string | null;
              }[]).map((p) => (
                <tr key={p.invoice_no}>
                  <Td className="tnum text-[13px] text-muted">{p.invoice_no}</Td>
                  <Td>{label(p.kind)}</Td>
                  <Td align="right" className="tnum font-medium">{rupees(p.amount_paise)}</Td>
                  <Td className="text-muted">{longDate(p.paid_on)}</Td>
                  <Td className="text-muted">{label(p.method)}</Td>
                  <Td className="text-muted">{longDate(p.period_end)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            title="No payments recorded"
            body="Record the installation charge or the first month to start the subscription."
          />
        )}
      </Panel>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel title="Invitations" description="Each link works once, for one address, and expires.">
          {invitations && invitations.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Sent to</Th>
                  <Th>Role</Th>
                  <Th>State</Th>
                </tr>
              </thead>
              <tbody>
                {(invitations as {
                  id: string; email: string; role: string; expires_at: string;
                  accepted_at: string | null; revoked_at: string | null; attempt_count: number;
                }[]).map((inv) => {
                  const state = inv.accepted_at
                    ? { text: 'Accepted', tone: 'good' as const }
                    : inv.revoked_at
                      ? { text: 'Withdrawn', tone: 'bad' as const }
                      : new Date(inv.expires_at) < new Date()
                        ? { text: 'Expired', tone: 'bad' as const }
                        : { text: `Expires ${longDate(inv.expires_at)}`, tone: 'warn' as const };
                  return (
                    <tr key={inv.id}>
                      <Td className="text-[13.5px]">{inv.email}</Td>
                      <Td>{label(inv.role)}</Td>
                      <Td>
                        <Badge tone={state.tone}>{state.text}</Badge>
                        {inv.attempt_count > 1 && (
                          <span className="tnum mt-0.5 block text-[12px] text-faint">
                            {inv.attempt_count} attempts
                          </span>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState title="No invitations yet" />
          )}
        </Panel>

        <Panel title="Support history">
          {tickets && tickets.length > 0 ? (
            <ul className="divide-y divide-line-soft">
              {(tickets as {
                id: string; subject: string; status: string; priority: string; created_at: string;
              }[]).map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-3 px-5 py-3">
                  <span>
                    <span className="block text-[13.5px] text-ink">{t.subject}</span>
                    <span className="block text-[12px] text-faint">{longDate(t.created_at)}</span>
                  </span>
                  <Badge tone={statusTone(t.status)}>{label(t.status)}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No support requests" body="Tickets raised by this institute appear here." />
          )}
        </Panel>
      </div>

      <div className="mt-5">
        <Notice tone="neutral">
          Founder accounts cannot read this institute&apos;s students, attendance, marks or fees.
          Reading any of that needs the owner to grant time-limited support access from their
          settings page, and every grant is recorded in the audit log.
        </Notice>
      </div>
    </>
  );
}
