import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, Field, Input, Select, EmptyState, StatTile, Notice,
  statusTone,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { addFeePlanAction, raiseInvoiceAction, recordFeePaymentAction } from '@/app/actions/owner';
import { rupees, longDate, label, today } from '@/lib/format';

export const metadata = { title: 'Fees' };

export default async function FeesPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [{ data: plans }, { data: invoices }, { data: payments }, { data: students }] =
    await Promise.all([
      supabase
        .from('fee_plans')
        .select('id, name, total_paise, instalments, frequency, is_active')
        .eq('institute_id', instituteId)
        .order('name'),
      supabase
        .from('fee_invoices')
        .select('id, student_id, invoice_no, period_label, amount_paise, due_date, status')
        .eq('institute_id', instituteId)
        .order('due_date', { ascending: false }),
      supabase
        .from('fee_payments')
        .select('id, invoice_id, student_id, amount_paise, paid_on, method, receipt_no, reference_no')
        .eq('institute_id', instituteId)
        .order('paid_on', { ascending: false }),
      supabase
        .from('students')
        .select('id, full_name, roll_no')
        .eq('institute_id', instituteId)
        .eq('status', 'active')
        .order('full_name'),
    ]);

  const planRows = (plans ?? []) as {
    id: string; name: string; total_paise: number; instalments: number; frequency: string;
  }[];
  const invoiceRows = (invoices ?? []) as {
    id: string; student_id: string; invoice_no: string; period_label: string | null;
    amount_paise: number; due_date: string; status: string;
  }[];
  const paymentRows = (payments ?? []) as {
    id: string; invoice_id: string; student_id: string; amount_paise: number;
    paid_on: string; method: string; receipt_no: string | null; reference_no: string | null;
  }[];
  const studentRows = (students ?? []) as { id: string; full_name: string; roll_no: string | null }[];
  const studentName = new Map(studentRows.map((s) => [s.id, s.full_name]));

  const paidOf = new Map<string, number>();
  for (const p of paymentRows) {
    paidOf.set(p.invoice_id, (paidOf.get(p.invoice_id) ?? 0) + Number(p.amount_paise));
  }

  const billed = invoiceRows
    .filter((i) => !['cancelled', 'waived'].includes(i.status))
    .reduce((s, i) => s + Number(i.amount_paise), 0);
  const collected = paymentRows.reduce((s, p) => s + Number(p.amount_paise), 0);
  const thisMonth = paymentRows
    .filter((p) => p.paid_on.slice(0, 7) === new Date().toISOString().slice(0, 7))
    .reduce((s, p) => s + Number(p.amount_paise), 0);
  const overdue = invoiceRows.filter(
    (i) => ['pending', 'partially_paid'].includes(i.status) && new Date(i.due_date) < new Date(),
  );

  const outstanding = invoiceRows.filter((i) => ['pending', 'partially_paid'].includes(i.status));

  return (
    <>
      <PageHead
        title="Fees"
        description="Invoices, offline payments and receipts. EduDesk records what you collected; it does not take payments from parents."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Collected this month" value={rupees(thisMonth)} tone="good" />
        <StatTile label="Collected in total" value={rupees(collected)} />
        <StatTile
          label="Still pending"
          value={rupees(billed - collected)}
          tone={billed - collected > 0 ? 'bad' : undefined}
        />
        <StatTile
          label="Overdue invoices"
          value={overdue.length}
          tone={overdue.length > 0 ? 'bad' : undefined}
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <Panel
            title="Outstanding invoices"
            description="Record a payment against an invoice as soon as the money comes in."
          >
            {outstanding.length > 0 ? (
              <div className="divide-y divide-line-soft">
                {outstanding.map((i) => {
                  const paid = paidOf.get(i.id) ?? 0;
                  const due = Number(i.amount_paise) - paid;
                  const isOverdue = new Date(i.due_date) < new Date();
                  return (
                    <div key={i.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-[14.5px] font-medium text-ink">
                            {studentName.get(i.student_id) ?? 'Unknown student'}
                          </p>
                          <p className="tnum text-[12.5px] text-faint">
                            {i.invoice_no}
                            {i.period_label ? ` · ${i.period_label}` : ''} · due{' '}
                            {longDate(i.due_date)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone={statusTone(i.status)}>{label(i.status)}</Badge>
                          {isOverdue && <Badge tone="bad">Overdue</Badge>}
                        </div>
                      </div>
                      <p className="tnum mt-1 text-[13.5px] text-muted">
                        {rupees(i.amount_paise)} billed · {rupees(paid)} received ·{' '}
                        <span className="font-medium text-bad-700">{rupees(due)} due</span>
                      </p>

                      <div className="mt-3 rounded-[8px] bg-canvas p-3">
                        <ActionForm action={recordFeePaymentAction} resetOnSuccess>
                          <input type="hidden" name="institute_id" value={instituteId} />
                          <input type="hidden" name="invoice_id" value={i.id} />
                          <input type="hidden" name="student_id" value={i.student_id} />
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <Field label="Amount (₹)">
                              <Input
                                name="amount"
                                type="number"
                                min="1"
                                step="0.01"
                                required
                                defaultValue={(due / 100).toFixed(2)}
                              />
                            </Field>
                            <Field label="Received on">
                              <Input name="paid_on" type="date" defaultValue={today()} />
                            </Field>
                            <Field label="Method">
                              <Select name="method" defaultValue="cash">
                                <option value="cash">Cash</option>
                                <option value="upi">UPI</option>
                                <option value="bank_transfer">Bank transfer</option>
                                <option value="cheque">Cheque</option>
                              </Select>
                            </Field>
                            <Field label="Receipt number">
                              <Input name="receipt_no" required placeholder="RCPT-001" />
                            </Field>
                          </div>
                          <Field label="Reference (UPI or cheque number)">
                            <Input name="reference_no" placeholder="Optional" />
                          </Field>
                          <Submit variant="secondary" size="sm" pendingLabel="Recording…">
                            Record payment
                          </Submit>
                        </ActionForm>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                title="Nothing outstanding"
                body={
                  invoiceRows.length === 0
                    ? 'Raise an invoice to start tracking fees.'
                    : 'Every invoice has been settled.'
                }
              />
            )}
          </Panel>

          <Panel title="Receipts issued">
            {paymentRows.length > 0 ? (
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Receipt</Th>
                    <Th>Student</Th>
                    <Th align="right">Amount</Th>
                    <Th>Received</Th>
                    <Th>Method</Th>
                  </tr>
                </thead>
                <tbody>
                  {paymentRows.map((p) => (
                    <tr key={p.id}>
                      <Td className="tnum text-[13px] text-muted">{p.receipt_no ?? '—'}</Td>
                      <Td className="font-medium text-ink">{studentName.get(p.student_id) ?? '—'}</Td>
                      <Td align="right" className="tnum font-medium">{rupees(p.amount_paise)}</Td>
                      <Td className="text-muted">{longDate(p.paid_on)}</Td>
                      <Td className="text-muted">{label(p.method)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            ) : (
              <EmptyState title="No payments recorded yet" />
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Raise an invoice">
            <div className="p-5">
              {studentRows.length === 0 ? (
                <Notice tone="warn">Add a student first.</Notice>
              ) : (
                <ActionForm action={raiseInvoiceAction} resetOnSuccess>
                  <input type="hidden" name="institute_id" value={instituteId} />
                  <Field label="Student">
                    <Select name="student_id" required>
                      {studentRows.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name}
                          {s.roll_no ? ` (${s.roll_no})` : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Fee plan">
                    <Select name="fee_plan_id" defaultValue="">
                      <option value="">None</option>
                      {planRows.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {rupees(p.total_paise)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Amount (₹)">
                      <Input name="amount" type="number" min="1" step="0.01" required />
                    </Field>
                    <Field label="Due date">
                      <Input name="due_date" type="date" required />
                    </Field>
                  </div>
                  <Field label="Invoice number">
                    <Input name="invoice_no" required placeholder="FEE-001" />
                  </Field>
                  <Field label="Period">
                    <Input name="period_label" placeholder="December 2026" />
                  </Field>
                  <Submit pendingLabel="Raising…">Raise invoice</Submit>
                </ActionForm>
              )}
            </div>
          </Panel>

          <Panel title="Fee plans">
            {planRows.length > 0 && (
              <ul className="divide-y divide-line-soft">
                {planRows.map((p) => (
                  <li key={p.id} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
                    <span className="text-[13.5px] text-ink">{p.name}</span>
                    <span className="tnum text-[13.5px] font-medium">
                      {rupees(p.total_paise)}
                      <span className="text-[12px] text-faint"> / {label(p.frequency)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t border-line-soft p-5">
              <ActionForm action={addFeePlanAction} resetOnSuccess>
                <input type="hidden" name="institute_id" value={instituteId} />
                <Field label="Plan name">
                  <Input name="name" required placeholder="Class 10 Monthly" />
                </Field>
                <Field label="Amount (₹)">
                  <Input name="total" type="number" min="1" step="0.01" required />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Instalments">
                    <Input name="instalments" type="number" min="1" max="24" defaultValue="1" />
                  </Field>
                  <Field label="Frequency">
                    <Select name="frequency" defaultValue="monthly">
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly</option>
                      <option value="one_time">One time</option>
                      <option value="custom">Custom</option>
                    </Select>
                  </Field>
                </div>
                <Submit variant="secondary" pendingLabel="Creating…">
                  Create fee plan
                </Submit>
              </ActionForm>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
