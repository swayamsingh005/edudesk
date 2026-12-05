import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, Field, Input, Select, EmptyState, statusTone,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { createInstituteAction } from '@/app/actions/founder';
import { longDate, label, rupees } from '@/lib/format';

export const metadata = { title: 'Institutes' };

const TEMPLATES = [
  ['classic_academic', 'Classic academic'],
  ['royal_premium', 'Royal and premium'],
  ['modern_minimal', 'Modern and minimalist'],
  ['creative_energetic', 'Creative and energetic'],
] as const;

export default async function InstitutesPage() {
  const supabase = await supabaseServer();

  const [{ data: institutes }, { data: subscriptions }] = await Promise.all([
    supabase
      .from('institutes')
      .select('id, code, name, slug, city, state, status, created_at, owner_email, onboarding_step')
      .order('created_at', { ascending: false }),
    supabase.from('subscriptions').select('institute_id, status, current_period_end, monthly_fee_paise'),
  ]);

  const subByInstitute = new Map(
    ((subscriptions ?? []) as {
      institute_id: string; status: string; current_period_end: string | null; monthly_fee_paise: number;
    }[]).map((s) => [s.institute_id, s]),
  );

  return (
    <>
      <PageHead
        title="Institutes"
        description="Every coaching institute on EduDesk, and the onboarding step each has reached."
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <Panel title="All institutes">
          {institutes && institutes.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Institute</Th>
                  <Th>Status</Th>
                  <Th>Subscription</Th>
                  <Th>Renews</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {(institutes as {
                  id: string; code: string; name: string; slug: string; city: string | null;
                  status: string; created_at: string; owner_email: string | null;
                }[]).map((inst) => {
                  const sub = subByInstitute.get(inst.id);
                  return (
                    <tr key={inst.id}>
                      <Td>
                        <span className="block font-medium text-ink">{inst.name}</span>
                        <span className="tnum block text-[12.5px] text-faint">
                          {inst.code} · {inst.city ?? 'City not set'} · added {longDate(inst.created_at)}
                        </span>
                      </Td>
                      <Td>
                        <Badge tone={statusTone(inst.status)}>{label(inst.status)}</Badge>
                      </Td>
                      <Td>
                        {sub ? (
                          <>
                            <Badge tone={statusTone(sub.status)}>{label(sub.status)}</Badge>
                            <span className="tnum mt-0.5 block text-[12.5px] text-faint">
                              {rupees(sub.monthly_fee_paise)}/month
                            </span>
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </Td>
                      <Td className="tnum text-muted">{longDate(sub?.current_period_end)}</Td>
                      <Td align="right">
                        <Link
                          href={`/founder/institutes/${inst.id}`}
                          className="text-[13.5px] font-medium text-brand-600 hover:underline"
                        >
                          Manage
                        </Link>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState
              title="No institutes yet"
              body="Fill in the form beside this to onboard your first customer."
            />
          )}
        </Panel>

        <Panel
          title="Create a new institute"
          description="This generates the institute code, its private workspace, its website and a single-use owner invitation."
        >
          <div className="p-5">
            <ActionForm action={createInstituteAction} resetOnSuccess>
              <Field label="Institute name">
                <Input name="name" required placeholder="Shiksha Classes" />
              </Field>

              <Field
                label="Website address"
                hint="Lowercase letters, numbers and hyphens. Used for the institute's public site."
              >
                <Input name="slug" required placeholder="shiksha-classes" pattern="[a-z0-9-]+" />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Owner's name">
                  <Input name="owner_name" required placeholder="Rohit Deshmukh" />
                </Field>
                <Field label="Owner's phone">
                  <Input name="owner_phone" placeholder="+91 90000 00000" />
                </Field>
              </div>

              <Field
                label="Owner's email"
                hint="The invitation can only be accepted by this address."
              >
                <Input name="owner_email" type="email" required placeholder="owner@example.com" />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="City">
                  <Input name="city" placeholder="Nagpur" />
                </Field>
                <Field label="State">
                  <Input name="state" placeholder="Maharashtra" />
                </Field>
              </div>

              <Field label="Website design">
                <Select name="template" defaultValue="classic_academic">
                  {TEMPLATES.map(([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
                </Select>
              </Field>

              <div className="rounded-[8px] border border-line bg-canvas p-3.5">
                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    name="setup_fee_paid"
                    className="mt-0.5 h-4 w-4 rounded border-line"
                  />
                  <span className="text-[13.5px] text-ink">
                    The ₹3,000 installation charge has been received
                    <span className="mt-0.5 block text-[12.5px] text-muted">
                      Records the payment and activates the subscription.
                    </span>
                  </span>
                </label>
                <div className="mt-3">
                  <Field label="Payment reference" hint="UPI reference or bank transaction number.">
                    <Input name="setup_reference" placeholder="UPI-123456789" />
                  </Field>
                </div>
              </div>

              <Submit pendingLabel="Creating the workspace…">Create institute</Submit>
            </ActionForm>
          </div>
        </Panel>
      </div>
    </>
  );
}
