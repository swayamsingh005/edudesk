import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Field, Input, Select, Textarea, EmptyState, StatTile,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { addExpenseAction } from '@/app/actions/owner';
import { rupees, longDate, label, today } from '@/lib/format';

export const metadata = { title: 'Finance' };

function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export default async function OwnerFinancePage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [{ data: payments }, { data: expenses }, { data: teachers }] = await Promise.all([
    supabase
      .from('fee_payments')
      .select('amount_paise, paid_on')
      .eq('institute_id', instituteId),
    supabase
      .from('expenses')
      .select('id, category, description, amount_paise, spent_on, teacher_id')
      .eq('institute_id', instituteId)
      .order('spent_on', { ascending: false }),
    supabase
      .from('teachers')
      .select('id, full_name')
      .eq('institute_id', instituteId)
      .eq('is_active', true)
      .order('full_name'),
  ]);

  const paymentRows = (payments ?? []) as { amount_paise: number; paid_on: string }[];
  const expenseRows = (expenses ?? []) as {
    id: string; category: string; description: string | null; amount_paise: number;
    spent_on: string; teacher_id: string | null;
  }[];
  const teacherRows = (teachers ?? []) as { id: string; full_name: string }[];
  const teacherName = new Map(teacherRows.map((t) => [t.id, t.full_name]));

  // Six-month income-and-expense comparison, computed here rather than
  // estimated: both figures come from the recorded rows.
  const months: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  const trend = months.map((key) => {
    const income = paymentRows
      .filter((p) => monthKey(p.paid_on) === key)
      .reduce((s, p) => s + Number(p.amount_paise), 0);
    const spend = expenseRows
      .filter((e) => monthKey(e.spent_on) === key)
      .reduce((s, e) => s + Number(e.amount_paise), 0);
    const [y, m] = key.split('-');
    return {
      key,
      month: new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-IN', {
        month: 'short',
        year: '2-digit',
      }),
      income,
      spend,
    };
  });

  const peak = Math.max(1, ...trend.map((t) => Math.max(t.income, t.spend)));
  const totalIncome = paymentRows.reduce((s, p) => s + Number(p.amount_paise), 0);
  const totalSpend = expenseRows.reduce((s, e) => s + Number(e.amount_paise), 0);
  const salaries = expenseRows
    .filter((e) => e.category === 'salary')
    .reduce((s, e) => s + Number(e.amount_paise), 0);

  const byCategory = new Map<string, number>();
  for (const e of expenseRows) {
    byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + Number(e.amount_paise));
  }

  return (
    <>
      <PageHead
        title="Finance"
        description="Fee income against what the institute spends. An operational summary, not accounting software."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Fee income recorded" value={rupees(totalIncome)} tone="good" />
        <StatTile label="Expenses recorded" value={rupees(totalSpend)} />
        <StatTile
          label="Surplus"
          value={rupees(totalIncome - totalSpend)}
          tone={totalIncome - totalSpend < 0 ? 'bad' : 'good'}
        />
        <StatTile label="Teacher salaries" value={rupees(salaries)} />
      </div>

      <Panel
        className="mt-5"
        title="Income and expenses, last six months"
        description="Bars are drawn to scale against the highest month shown."
      >
        <div className="space-y-3 p-5">
          {trend.map((t) => (
            <div key={t.key}>
              <div className="flex items-baseline justify-between text-[13px]">
                <span className="font-medium text-ink">{t.month}</span>
                <span className="tnum text-muted">
                  {rupees(t.income)} in · {rupees(t.spend)} out
                </span>
              </div>
              <div className="mt-1 space-y-1">
                <div className="h-2.5 w-full rounded-full bg-line-soft">
                  <div
                    className="h-2.5 rounded-full bg-good-700"
                    style={{ width: `${Math.round((t.income / peak) * 100)}%` }}
                    role="img"
                    aria-label={`Income ${rupees(t.income)}`}
                  />
                </div>
                <div className="h-2.5 w-full rounded-full bg-line-soft">
                  <div
                    className="h-2.5 rounded-full bg-navy-700"
                    style={{ width: `${Math.round((t.spend / peak) * 100)}%` }}
                    role="img"
                    aria-label={`Expenses ${rupees(t.spend)}`}
                  />
                </div>
              </div>
            </div>
          ))}
          <div className="flex items-center gap-5 pt-1 text-[12.5px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-good-700" /> Fee income
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-navy-700" /> Expenses
            </span>
          </div>
        </div>
      </Panel>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
        <Panel title="Expenses">
          {expenseRows.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Category</Th>
                  <Th>Details</Th>
                  <Th align="right">Amount</Th>
                  <Th>Date</Th>
                </tr>
              </thead>
              <tbody>
                {expenseRows.map((e) => (
                  <tr key={e.id}>
                    <Td className="font-medium text-ink">{label(e.category)}</Td>
                    <Td className="text-muted">
                      {e.description ?? '—'}
                      {e.teacher_id && (
                        <span className="block text-[12.5px] text-faint">
                          {teacherName.get(e.teacher_id) ?? ''}
                        </span>
                      )}
                    </Td>
                    <Td align="right" className="tnum font-medium">{rupees(e.amount_paise)}</Td>
                    <Td className="text-muted">{longDate(e.spent_on)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState
              title="No expenses recorded"
              body="Record rent, salaries and other costs to see where the money goes."
            />
          )}
        </Panel>

        <div className="space-y-5">
          <Panel title="Record an expense">
            <div className="p-5">
              <ActionForm action={addExpenseAction} resetOnSuccess>
                <input type="hidden" name="institute_id" value={instituteId} />
                <Field label="Category">
                  <Select name="category" defaultValue="rent">
                    {['salary', 'rent', 'utilities', 'marketing', 'materials', 'maintenance', 'other'].map(
                      (c) => (
                        <option key={c} value={c}>
                          {label(c)}
                        </option>
                      ),
                    )}
                  </Select>
                </Field>
                <Field label="Amount (₹)">
                  <Input name="amount" type="number" min="1" step="0.01" required />
                </Field>
                <Field label="Spent on">
                  <Input name="spent_on" type="date" defaultValue={today()} />
                </Field>
                <Field label="Teacher" hint="For a salary payment.">
                  <Select name="teacher_id" defaultValue="">
                    <option value="">Not applicable</option>
                    {teacherRows.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Details">
                  <Textarea name="description" placeholder="December rent for the Sitabuldi centre" />
                </Field>
                <Submit pendingLabel="Recording…">Record expense</Submit>
              </ActionForm>
            </div>
          </Panel>

          {byCategory.size > 0 && (
            <Panel title="Spending by category">
              <ul className="divide-y divide-line-soft">
                {[...byCategory.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([cat, amount]) => (
                    <li key={cat} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
                      <span className="text-[13.5px] text-ink">{label(cat)}</span>
                      <span className="tnum text-[13.5px] font-medium">{rupees(amount)}</span>
                    </li>
                  ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>

      <p className="mt-4 text-[13px] text-faint">
        Teachers cannot see this page or anything on it, including salary entries that name them.
      </p>
    </>
  );
}
