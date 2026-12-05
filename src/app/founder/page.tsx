import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, StatTile, Badge, PageHead, TableWrap, Th, Td, EmptyState, Notice, statusTone,
} from '@/components/ui';
import { ConfirmForm, Submit } from '@/components/action-form';
import { RevenueChart, type RevenuePoint } from '@/components/revenue-chart';
import { runBillingSweepAction } from '@/app/actions/founder';
import { rupees, longDate, label } from '@/lib/format';

export const metadata = { title: 'Platform overview' };

interface Overview {
  institutes_total: number;
  institutes_active: number;
  institutes_suspended: number;
  institutes_pending: number;
  subscriptions_active: number;
  subscriptions_overdue: number;
  mrr_paise: number;
  installation_revenue_paise: number;
  subscription_revenue_paise: number;
  total_revenue_paise: number;
  expenses_paise: number;
  operating_surplus_paise: number;
  students_total: number;
  teachers_total: number;
  open_tickets: number;
  leads_open: number;
}

export default async function FounderOverviewPage() {
  const supabase = await supabaseServer();

  const [{ data: overview, error }, { data: institutes }, { data: payments }, { data: activity }] =
    await Promise.all([
      supabase.rpc('platform_overview'),
      supabase
        .from('institutes')
        .select('id, code, name, city, status, created_at, onboarding_step')
        .order('created_at', { ascending: false })
        .limit(8),
      supabase
        .from('subscription_payments')
        .select('kind, amount_paise, paid_on')
        .order('paid_on', { ascending: true }),
      supabase
        .from('audit_logs')
        .select('action, entity_type, created_at, institute_id')
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

  if (error || !overview) {
    return (
      <>
        <PageHead title="Platform overview" />
        <Notice tone="bad">
          The platform figures could not be loaded: {error?.message ?? 'no data returned'}
        </Notice>
      </>
    );
  }

  const o = overview as Overview;

  // Group recorded payments by month for the chart, in rupees.
  const byMonth = new Map<string, RevenuePoint>();
  for (const p of (payments ?? []) as { kind: string; amount_paise: number; paid_on: string }[]) {
    const d = new Date(p.paid_on);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const month = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
    const point = byMonth.get(key) ?? { month, installation: 0, subscription: 0 };
    const rupeeValue = p.amount_paise / 100;
    if (p.kind === 'installation') point.installation += rupeeValue;
    else point.subscription += rupeeValue;
    byMonth.set(key, point);
  }
  const chart = [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v).slice(-12);

  return (
    <>
      <PageHead
        title="Platform overview"
        description="Business figures across every institute on EduDesk."
        actions={
          <ConfirmForm
            action={runBillingSweepAction}
            message="Review every subscription and move overdue accounts through grace period to suspension? Institute data is never deleted."
          >
            <Submit variant="secondary" size="sm" pendingLabel="Reviewing…">
              Review billing states
            </Submit>
          </ConfirmForm>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Monthly recurring revenue"
          value={rupees(o.mrr_paise)}
          sub={`${o.subscriptions_active} active subscriptions`}
        />
        <StatTile
          label="Total revenue recorded"
          value={rupees(o.total_revenue_paise)}
          sub={`${rupees(o.installation_revenue_paise)} installation`}
        />
        <StatTile label="Business expenses" value={rupees(o.expenses_paise)} />
        <StatTile
          label="Operating surplus"
          value={rupees(o.operating_surplus_paise)}
          tone={o.operating_surplus_paise < 0 ? 'bad' : 'good'}
          sub="Revenue less recorded expenses"
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Institutes"
          value={o.institutes_total}
          sub={`${o.institutes_active} active · ${o.institutes_pending} setting up · ${o.institutes_suspended} suspended`}
        />
        <StatTile
          label="Payments overdue"
          value={o.subscriptions_overdue}
          tone={o.subscriptions_overdue > 0 ? 'bad' : undefined}
        />
        <StatTile
          label="Students and teachers"
          value={`${o.students_total} · ${o.teachers_total}`}
          sub="Counts only — no founder access to records"
        />
        <StatTile
          label="Open support tickets"
          value={o.open_tickets}
          sub={`${o.leads_open} prospects in the pipeline`}
        />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Revenue by month" description="Installation charges and subscription income.">
          <RevenueChart data={chart} />
        </Panel>

        <Panel
          title="Recent customer activity"
          description="From the audit log. Entries never carry a child's personal information."
        >
          {activity && activity.length > 0 ? (
            <ul className="divide-y divide-line-soft">
              {(activity as { action: string; created_at: string }[]).map((a, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
                  <span className="text-[13.5px] text-ink">{label(a.action.replace(/\./g, ' '))}</span>
                  <span className="shrink-0 text-[12px] text-faint">{longDate(a.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No activity yet" body="Actions appear here as institutes use EduDesk." />
          )}
        </Panel>
      </div>

      <Panel
        className="mt-5"
        title="Newest institutes"
        actions={
          <Link
            href="/founder/institutes"
            className="text-[13.5px] font-medium text-brand-600 hover:underline"
          >
            All institutes
          </Link>
        }
      >
        {institutes && institutes.length > 0 ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>Institute</Th>
                <Th>Code</Th>
                <Th>City</Th>
                <Th>Status</Th>
                <Th>Added</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {(institutes as {
                id: string; code: string; name: string; city: string | null;
                status: string; created_at: string;
              }[]).map((inst) => (
                <tr key={inst.id}>
                  <Td className="font-medium text-ink">{inst.name}</Td>
                  <Td className="tnum text-muted">{inst.code}</Td>
                  <Td className="text-muted">{inst.city ?? '—'}</Td>
                  <Td>
                    <Badge tone={statusTone(inst.status)}>{label(inst.status)}</Badge>
                  </Td>
                  <Td className="text-muted">{longDate(inst.created_at)}</Td>
                  <Td align="right">
                    <Link
                      href={`/founder/institutes/${inst.id}`}
                      className="text-[13.5px] font-medium text-brand-600 hover:underline"
                    >
                      Manage
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            title="No institutes yet"
            body="Create the first one to start onboarding a customer."
            action={
              <Link
                href="/founder/institutes"
                className="rounded-[8px] bg-brand-600 px-3.5 py-2 text-[14px] font-medium text-white hover:bg-brand-700"
              >
                Create an institute
              </Link>
            }
          />
        )}
      </Panel>
    </>
  );
}
