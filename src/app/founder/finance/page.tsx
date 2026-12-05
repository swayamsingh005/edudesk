import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Field, Input, Select, Textarea, StatTile, EmptyState, Notice,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { addPlatformExpenseAction } from '@/app/actions/founder';
import { rupees, longDate, label } from '@/lib/format';

export const metadata = { title: 'Finance' };

export default async function FounderFinancePage() {
  const supabase = await supabaseServer();

  const [{ data: payments }, { data: expenses }] = await Promise.all([
    supabase
      .from('subscription_payments')
      .select('invoice_no, institute_id, kind, amount_paise, paid_on, method')
      .order('paid_on', { ascending: false })
      .limit(50),
    supabase
      .from('platform_expenses')
      .select('id, category, description, amount_paise, spent_on')
      .order('spent_on', { ascending: false }),
  ]);

  const paymentRows = (payments ?? []) as {
    invoice_no: string; kind: string; amount_paise: number; paid_on: string; method: string;
  }[];
  const expenseRows = (expenses ?? []) as {
    id: string; category: string; description: string | null; amount_paise: number; spent_on: string;
  }[];

  const revenue = paymentRows.reduce((s, p) => s + Number(p.amount_paise), 0);
  const spent = expenseRows.reduce((s, e) => s + Number(e.amount_paise), 0);
  const thisMonth = (iso: string) => iso.slice(0, 7) === new Date().toISOString().slice(0, 7);
  const revenueMonth = paymentRows.filter((p) => thisMonth(p.paid_on)).reduce((s, p) => s + Number(p.amount_paise), 0);
  const spentMonth = expenseRows.filter((e) => thisMonth(e.spent_on)).reduce((s, e) => s + Number(e.amount_paise), 0);

  // Budget rule from the brief: stay under ₹20,000 of business spend.
  const BUDGET_PAISE = 2_000_000;

  return (
    <>
      <PageHead
        title="Finance"
        description="EduDesk's own revenue and business expenses. Institute fee collections are not shown here — they belong to each institute."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Revenue recorded" value={rupees(revenue)} sub={`${rupees(revenueMonth)} this month`} />
        <StatTile label="Business expenses" value={rupees(spent)} sub={`${rupees(spentMonth)} this month`} />
        <StatTile
          label="Operating surplus"
          value={rupees(revenue - spent)}
          tone={revenue - spent < 0 ? 'bad' : 'good'}
        />
        <StatTile
          label="Budget remaining"
          value={rupees(Math.max(0, BUDGET_PAISE - spent))}
          sub="Against the ₹20,000 start-up budget"
          tone={spent > BUDGET_PAISE ? 'bad' : undefined}
        />
      </div>

      {spent > BUDGET_PAISE && (
        <div className="mt-4">
          <Notice tone="warn">
            Recorded business spend has passed the ₹20,000 budget set for the launch. Review the
            expense list before taking on anything further.
          </Notice>
        </div>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
        <Panel title="Income received" description="Installation charges and monthly subscriptions.">
          {paymentRows.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Invoice</Th>
                  <Th>For</Th>
                  <Th align="right">Amount</Th>
                  <Th>Received</Th>
                  <Th>Method</Th>
                </tr>
              </thead>
              <tbody>
                {paymentRows.map((p) => (
                  <tr key={p.invoice_no}>
                    <Td className="tnum text-[13px] text-muted">{p.invoice_no}</Td>
                    <Td>{label(p.kind)}</Td>
                    <Td align="right" className="tnum font-medium">{rupees(p.amount_paise)}</Td>
                    <Td className="text-muted">{longDate(p.paid_on)}</Td>
                    <Td className="text-muted">{label(p.method)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState title="No income yet" body="Record a payment from an institute's page." />
          )}
        </Panel>

        <Panel title="Record a business expense">
          <div className="p-5">
            <ActionForm action={addPlatformExpenseAction} resetOnSuccess>
              <Field label="Category">
                <Select name="category" defaultValue="other">
                  {['marketing', 'materials', 'utilities', 'maintenance', 'other'].map((c) => (
                    <option key={c} value={c}>
                      {label(c)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Amount (₹)">
                <Input name="amount" type="number" min="1" step="0.01" required />
              </Field>
              <Field label="What it was for">
                <Textarea name="description" placeholder="Domain renewal for one year" />
              </Field>
              <Submit pendingLabel="Recording…">Record expense</Submit>
            </ActionForm>
          </div>
        </Panel>
      </div>

      <Panel className="mt-5" title="Expenses">
        {expenseRows.length > 0 ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>Category</Th>
                <Th>Description</Th>
                <Th align="right">Amount</Th>
                <Th>Date</Th>
              </tr>
            </thead>
            <tbody>
              {expenseRows.map((e) => (
                <tr key={e.id}>
                  <Td>{label(e.category)}</Td>
                  <Td className="text-muted">{e.description ?? '—'}</Td>
                  <Td align="right" className="tnum font-medium">{rupees(e.amount_paise)}</Td>
                  <Td className="text-muted">{longDate(e.spent_on)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState title="No expenses recorded" />
        )}
      </Panel>

      <p className="mt-4 text-[13px] text-faint">
        These are operational summaries for running the business. They are not a substitute for
        accounting software or for professional advice on tax and compliance.
      </p>
    </>
  );
}
