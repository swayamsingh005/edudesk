import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, Field, Select, Textarea, EmptyState, Notice,
} from '@/components/ui';
import { ActionForm, ConfirmForm, Submit } from '@/components/action-form';
import { grantSupportAccessAction, revokeSupportAccessAction } from '@/app/actions/owner';
import { rupees, longDate, label } from '@/lib/format';

export const metadata = { title: 'Settings' };

export default async function OwnerSettingsPage({
  params,
}: {
  params: Promise<{ instituteId: string }>;
}) {
  const { instituteId } = await params;
  const supabase = await supabaseServer();

  const [{ data: institute }, { data: subscription }, { data: grants }, { data: founders }, { data: audit }] =
    await Promise.all([
      supabase.from('institutes').select('*').eq('id', instituteId).maybeSingle(),
      supabase.from('subscriptions').select('*').eq('institute_id', instituteId).maybeSingle(),
      supabase
        .from('support_access_grants')
        .select('id, grantee_id, scope, reason, expires_at, revoked_at, created_at')
        .eq('institute_id', instituteId)
        .order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, full_name, email, is_founder').eq('is_founder', true),
      supabase
        .from('audit_logs')
        .select('id, action, actor_role, detail, created_at')
        .eq('institute_id', instituteId)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

  const inst = institute as {
    id: string; code: string; name: string; slug: string; status: string;
    max_students: number; max_teachers: number; created_at: string;
  } | null;
  const sub = subscription as {
    status: string; monthly_fee_paise: number; current_period_end: string | null;
    grace_days: number; started_on: string | null;
  } | null;
  const grantRows = (grants ?? []) as {
    id: string; grantee_id: string; scope: string[]; reason: string;
    expires_at: string; revoked_at: string | null; created_at: string;
  }[];
  const founderRows = (founders ?? []) as {
    id: string; full_name: string; email: string | null;
  }[];
  const auditRows = (audit ?? []) as {
    id: number; action: string; actor_role: string | null;
    detail: Record<string, unknown>; created_at: string;
  }[];

  const activeGrants = grantRows.filter(
    (g) => !g.revoked_at && new Date(g.expires_at) > new Date(),
  );
  const founderName = new Map(founderRows.map((f) => [f.id, f.full_name]));

  return (
    <>
      <PageHead
        title="Settings"
        description="Your subscription, support access and the record of what has happened in this workspace."
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Institute">
          <dl className="divide-y divide-line-soft">
            {[
              ['Name', inst?.name ?? '—'],
              ['Institute code', inst?.code ?? '—'],
              ['Website address', inst ? `/site/${inst.slug}` : '—'],
              ['Status', label(inst?.status)],
              ['Student limit', String(inst?.max_students ?? '—')],
              ['Teacher limit', String(inst?.max_teachers ?? '—')],
              ['On EduDesk since', longDate(inst?.created_at)],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 px-5 py-2.5">
                <dt className="text-[13.5px] text-muted">{k}</dt>
                <dd className="text-right text-[13.5px] font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel title="Subscription">
          <dl className="divide-y divide-line-soft">
            {[
              ['Plan', `${rupees(sub?.monthly_fee_paise ?? 79900)} per month`],
              ['Status', label(sub?.status)],
              ['Started', longDate(sub?.started_on)],
              ['Paid until', longDate(sub?.current_period_end)],
              ['Grace period', `${sub?.grace_days ?? 7} days`],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 px-5 py-2.5">
                <dt className="text-[13.5px] text-muted">{k}</dt>
                <dd className="text-right text-[13.5px] font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="border-t border-line-soft p-5">
            <Notice tone="neutral">
              Payments are confirmed manually by EduDesk. If a renewal lapses, access becomes
              read-only after a grace period — your records are never deleted, and you can export
              everything at any time.
            </Notice>
          </div>
        </Panel>
      </div>

      <Panel
        className="mt-5"
        title="Support access to your records"
        description="EduDesk staff cannot read your students, attendance, marks or fees. If you need help with your data, you grant access here — narrow, time-limited and recorded."
      >
        <div className="p-5">
          {activeGrants.length > 0 && (
            <div className="mb-4">
              <Notice tone="warn">
                Support currently has access to this institute. Revoke it as soon as the issue is
                resolved.
              </Notice>
            </div>
          )}

          {founderRows.length === 0 ? (
            <Notice tone="neutral">No EduDesk support account is available to grant access to.</Notice>
          ) : (
            <ActionForm action={grantSupportAccessAction} resetOnSuccess>
              <input type="hidden" name="institute_id" value={instituteId} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Support account">
                  <Select name="grantee_id" required>
                    {founderRows.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.full_name}
                        {f.email ? ` (${f.email})` : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="For how long" hint="Access ends automatically.">
                  <Select name="hours" defaultValue="24">
                    <option value="2">2 hours</option>
                    <option value="24">1 day</option>
                    <option value="72">3 days</option>
                    <option value="168">7 days</option>
                  </Select>
                </Field>
              </div>

              <fieldset>
                <legend className="mb-1.5 text-[13px] font-medium text-ink">What they may see</legend>
                <div className="space-y-1.5">
                  {[
                    ['students', 'Student profiles'],
                    ['attendance', 'Attendance records'],
                    ['examinations', 'Examination marks and results'],
                  ].map(([value, text]) => (
                    <label key={value} className="flex items-center gap-2 text-[13.5px] text-ink">
                      <input
                        type="checkbox"
                        name="scope"
                        value={value}
                        className="h-4 w-4 rounded border-line"
                      />
                      {text}
                    </label>
                  ))}
                </div>
              </fieldset>

              <Field label="Why access is needed" hint="Kept in the audit log.">
                <Textarea name="reason" required placeholder="Support ticket #12: attendance import went wrong" />
              </Field>

              <Submit variant="secondary" pendingLabel="Granting…">
                Grant support access
              </Submit>
            </ActionForm>
          )}
        </div>

        {grantRows.length > 0 && (
          <TableWrap>
            <thead>
              <tr>
                <Th>Granted to</Th>
                <Th>Scope</Th>
                <Th>Reason</Th>
                <Th>State</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {grantRows.map((g) => {
                const expired = new Date(g.expires_at) <= new Date();
                const live = !g.revoked_at && !expired;
                return (
                  <tr key={g.id}>
                    <Td className="font-medium text-ink">{founderName.get(g.grantee_id) ?? 'Support'}</Td>
                    <Td>
                      <span className="flex flex-wrap gap-1">
                        {g.scope.map((s) => (
                          <Badge key={s} tone="neutral">
                            {label(s)}
                          </Badge>
                        ))}
                      </span>
                    </Td>
                    <Td className="text-[13px] text-muted">{g.reason}</Td>
                    <Td>
                      {g.revoked_at ? (
                        <Badge tone="neutral">Revoked</Badge>
                      ) : expired ? (
                        <Badge tone="neutral">Expired</Badge>
                      ) : (
                        <Badge tone="warn">Active until {longDate(g.expires_at)}</Badge>
                      )}
                    </Td>
                    <Td align="right">
                      {live && (
                        <ConfirmForm
                          action={revokeSupportAccessAction}
                          message="Revoke this support access now?"
                        >
                          <input type="hidden" name="institute_id" value={instituteId} />
                          <input type="hidden" name="grant_id" value={g.id} />
                          <Submit variant="ghost" size="sm" pendingLabel="Revoking…">
                            Revoke
                          </Submit>
                        </ConfirmForm>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Panel>

      <Panel
        className="mt-5"
        title="Export your data"
        description="Everything this institute holds — students, batches, attendance, results and fee records — as one JSON file."
      >
        <div className="p-5">
          <a
            href={`/api/export/${instituteId}`}
            className="inline-flex items-center rounded-[8px] border border-line bg-surface px-3.5 py-2 text-[14px] font-medium text-ink hover:bg-canvas"
          >
            Download export
          </a>
          <p className="mt-2 text-[12.5px] text-muted">
            Available whatever your subscription state, including after cancellation, so your
            records are never held hostage. Each export is recorded in the activity log below.
          </p>
        </div>
      </Panel>

      <Panel
        className="mt-5"
        title="Activity in this workspace"
        description="Append-only. Nobody, including EduDesk, can edit or remove an entry."
      >
        {auditRows.length > 0 ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>What happened</Th>
                <Th>By</Th>
              </tr>
            </thead>
            <tbody>
              {auditRows.map((a) => (
                <tr key={a.id}>
                  <Td className="whitespace-nowrap text-[13px] text-muted">{longDate(a.created_at)}</Td>
                  <Td className="text-[13.5px] text-ink">{label(a.action.replace(/\./g, ' '))}</Td>
                  <Td>
                    <Badge tone="neutral">{label(a.actor_role ?? 'system')}</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState title="Nothing recorded yet" />
        )}
      </Panel>

      <p className="mt-4 text-[13px] text-faint">
        EduDesk is built with India&apos;s data protection requirements in mind and keeps student
        data to the minimum needed to run your institute. That is a design goal, not a certified
        compliance claim: no legal review has been carried out, and no system can be called
        absolutely secure.
      </p>
    </>
  );
}
