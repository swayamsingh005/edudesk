import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, Badge, Field, Input, Select, EmptyState, StatTile, statusTone,
} from '@/components/ui';
import { ActionForm, ConfirmForm, Submit } from '@/components/action-form';
import { updateEnquiryAction, convertEnquiryAction } from '@/app/actions/owner';
import { longDate, label } from '@/lib/format';

export const metadata = { title: 'Admissions' };

const STATUSES = ['new', 'contacted', 'demo_scheduled', 'converted', 'lost'] as const;

export default async function AdmissionsPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const { data: enquiries } = await supabase
    .from('admission_enquiries')
    .select(
      'id, student_name, guardian_name, phone, email, class_level, interested_in, source, status, follow_up_on, notes, created_at, converted_student_id',
    )
    .eq('institute_id', instituteId)
    .order('created_at', { ascending: false });

  const rows = (enquiries ?? []) as {
    id: string; student_name: string; guardian_name: string | null; phone: string | null;
    email: string | null; class_level: string | null; interested_in: string | null;
    source: string; status: string; follow_up_on: string | null; notes: string | null;
    created_at: string; converted_student_id: string | null;
  }[];

  const open = rows.filter((r) => !['converted', 'lost'].includes(r.status));
  const dueNow = open.filter((r) => r.follow_up_on && new Date(r.follow_up_on) <= new Date());
  const fromWebsite = rows.filter((r) => r.source === 'website');

  return (
    <>
      <PageHead
        title="Admissions"
        description="Enquiries from walk-ins, phone calls and your public website, with follow-up dates."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Open enquiries" value={open.length} />
        <StatTile
          label="Follow-up due"
          value={dueNow.length}
          tone={dueNow.length > 0 ? 'bad' : undefined}
        />
        <StatTile label="From the website" value={fromWebsite.length} />
        <StatTile
          label="Admitted"
          value={rows.filter((r) => r.status === 'converted').length}
          tone="good"
        />
      </div>

      <Panel className="mt-5" title={`All enquiries (${rows.length})`}>
        {rows.length > 0 ? (
          <div className="divide-y divide-line-soft">
            {rows.map((e) => {
              const overdue = e.follow_up_on && new Date(e.follow_up_on) <= new Date();
              return (
                <div key={e.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-ink">{e.student_name}</p>
                      <p className="text-[12.5px] text-faint">
                        {[
                          e.class_level,
                          e.guardian_name,
                          e.phone,
                          e.email,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </p>
                      <p className="mt-0.5 text-[12.5px] text-faint">
                        {label(e.source)} · received {longDate(e.created_at)}
                      </p>
                      {e.interested_in && (
                        <p className="mt-1 text-[13.5px] text-muted">
                          Interested in: {e.interested_in}
                        </p>
                      )}
                      {e.notes && <p className="mt-1 text-[13.5px] text-muted">{e.notes}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <Badge tone={statusTone(e.status)}>{label(e.status)}</Badge>
                      {overdue && !['converted', 'lost'].includes(e.status) && (
                        <Badge tone="bad">Follow up</Badge>
                      )}
                    </div>
                  </div>

                  {!['converted'].includes(e.status) && (
                    <div className="mt-3 grid gap-3 lg:grid-cols-2">
                      <div className="rounded-[8px] bg-canvas p-3">
                        <ActionForm action={updateEnquiryAction} hideSuccess>
                          <input type="hidden" name="institute_id" value={instituteId} />
                          <input type="hidden" name="enquiry_id" value={e.id} />
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Status">
                              <Select name="status" defaultValue={e.status} className="text-[13px]">
                                {STATUSES.filter((s) => s !== 'converted').map((s) => (
                                  <option key={s} value={s}>
                                    {label(s)}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field label="Follow up on">
                              <Input
                                name="follow_up_on"
                                type="date"
                                defaultValue={e.follow_up_on ?? ''}
                                className="text-[13px]"
                              />
                            </Field>
                          </div>
                          <Submit variant="secondary" size="sm" pendingLabel="Saving…">
                            Save enquiry
                          </Submit>
                        </ActionForm>
                      </div>

                      <div className="rounded-[8px] bg-canvas p-3">
                        <p className="mb-2 text-[13px] text-muted">
                          Ready to admit? This creates a student profile from these details.
                        </p>
                        <ConfirmForm
                          action={convertEnquiryAction}
                          message={`Admit ${e.student_name} as a student? You can then assign a batch and link a parent.`}
                        >
                          <input type="hidden" name="institute_id" value={instituteId} />
                          <input type="hidden" name="enquiry_id" value={e.id} />
                          <input type="hidden" name="student_name" value={e.student_name} />
                          <input type="hidden" name="guardian_name" value={e.guardian_name ?? ''} />
                          <input type="hidden" name="phone" value={e.phone ?? ''} />
                          <input type="hidden" name="class_level" value={e.class_level ?? ''} />
                          <Submit size="sm" pendingLabel="Admitting…">
                            Admit as student
                          </Submit>
                        </ConfirmForm>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title="No enquiries yet"
            body="Publish your website and the enquiry form there will send prospective parents straight to this page."
          />
        )}
      </Panel>
    </>
  );
}
