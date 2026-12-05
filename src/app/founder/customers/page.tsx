import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, Field, Input, Select, Textarea, EmptyState, StatTile,
} from '@/components/ui';
import { ActionForm, Submit } from '@/components/action-form';
import { saveLeadAction, updateLeadStageAction } from '@/app/actions/founder';
import { longDate, label } from '@/lib/format';

export const metadata = { title: 'Customers' };

const STAGES = ['new', 'contacted', 'demo_scheduled', 'negotiation', 'won', 'lost'] as const;

function stageTone(stage: string): 'good' | 'bad' | 'warn' | 'info' | 'neutral' {
  if (stage === 'won') return 'good';
  if (stage === 'lost') return 'bad';
  if (stage === 'negotiation' || stage === 'demo_scheduled') return 'warn';
  if (stage === 'contacted') return 'info';
  return 'neutral';
}

export default async function CustomersPage() {
  const supabase = await supabaseServer();
  const { data: leads } = await supabase
    .from('platform_leads')
    .select('*')
    .order('created_at', { ascending: false });

  const rows = (leads ?? []) as {
    id: string; institute_name: string; contact_name: string | null; phone: string | null;
    email: string | null; city: string | null; stage: string; demo_on: string | null;
    follow_up_on: string | null; notes: string | null; created_at: string;
  }[];

  const open = rows.filter((r) => !['won', 'lost'].includes(r.stage));
  const dueToday = open.filter(
    (r) => r.follow_up_on && new Date(r.follow_up_on) <= new Date(),
  );

  return (
    <>
      <PageHead
        title="Customers"
        description="Prospective institutes, demonstrations and follow-ups. Sales contacts only — no student data."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Open prospects" value={open.length} />
        <StatTile
          label="Follow-up due"
          value={dueToday.length}
          tone={dueToday.length > 0 ? 'bad' : undefined}
        />
        <StatTile label="Won" value={rows.filter((r) => r.stage === 'won').length} tone="good" />
        <StatTile label="Lost" value={rows.filter((r) => r.stage === 'lost').length} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
        <Panel title="Sales pipeline">
          {rows.length > 0 ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Institute</Th>
                  <Th>Contact</Th>
                  <Th>Follow up</Th>
                  <Th>Stage</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((lead) => (
                  <tr key={lead.id}>
                    <Td>
                      <span className="block font-medium text-ink">{lead.institute_name}</span>
                      <span className="block text-[12.5px] text-faint">
                        {lead.city ?? 'City not set'} · added {longDate(lead.created_at)}
                      </span>
                      {lead.notes && (
                        <span className="mt-0.5 block text-[12.5px] text-muted">{lead.notes}</span>
                      )}
                    </Td>
                    <Td className="text-[13.5px] text-muted">
                      {lead.contact_name ?? '—'}
                      {lead.phone && <span className="tnum block">{lead.phone}</span>}
                      {lead.email && <span className="block">{lead.email}</span>}
                    </Td>
                    <Td className="text-[13.5px] text-muted">
                      {lead.follow_up_on ? longDate(lead.follow_up_on) : '—'}
                      {lead.demo_on && (
                        <span className="block text-[12px] text-faint">
                          Demo {longDate(lead.demo_on)}
                        </span>
                      )}
                    </Td>
                    <Td>
                      <ActionForm action={updateLeadStageAction} hideSuccess className="space-y-2">
                        <input type="hidden" name="id" value={lead.id} />
                        <Badge tone={stageTone(lead.stage)}>{label(lead.stage)}</Badge>
                        <Select name="stage" defaultValue={lead.stage} className="text-[13px]">
                          {STAGES.map((s) => (
                            <option key={s} value={s}>
                              {label(s)}
                            </option>
                          ))}
                        </Select>
                        <Submit variant="ghost" size="sm" pendingLabel="Saving…">
                          Update stage
                        </Submit>
                      </ActionForm>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState
              title="No prospects yet"
              body="Add the institutes you are talking to so follow-ups do not get lost."
            />
          )}
        </Panel>

        <Panel title="Add a prospect">
          <div className="p-5">
            <ActionForm action={saveLeadAction} resetOnSuccess>
              <Field label="Institute name">
                <Input name="institute_name" required placeholder="Pragati Academy" />
              </Field>
              <Field label="Contact person">
                <Input name="contact_name" placeholder="Meena Iyer" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Phone">
                  <Input name="phone" placeholder="+91 90000 00000" />
                </Field>
                <Field label="City">
                  <Input name="city" placeholder="Pune" />
                </Field>
              </div>
              <Field label="Email">
                <Input name="email" type="email" placeholder="contact@example.com" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Stage">
                  <Select name="stage" defaultValue="new">
                    {STAGES.map((s) => (
                      <option key={s} value={s}>
                        {label(s)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Follow up on">
                  <Input name="follow_up_on" type="date" />
                </Field>
              </div>
              <Field label="Notes">
                <Textarea name="notes" placeholder="Runs two branches, wants fee tracking first." />
              </Field>
              <Submit pendingLabel="Saving…">Add prospect</Submit>
            </ActionForm>
          </div>
        </Panel>
      </div>
    </>
  );
}
