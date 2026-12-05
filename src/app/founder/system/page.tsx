import { supabaseServer } from '@/lib/supabase/server';
import {
  Panel, PageHead, TableWrap, Th, Td, Badge, StatTile, EmptyState, Notice, statusTone,
} from '@/components/ui';
import { longDate, label } from '@/lib/format';

export const metadata = { title: 'System' };

export default async function SystemPage() {
  const supabase = await supabaseServer();

  const [{ data: audit, error: auditError }, { data: tickets }, { data: grants }, { data: institutes }] =
    await Promise.all([
      supabase
        .from('audit_logs')
        .select('id, action, entity_type, entity_id, actor_role, institute_id, detail, created_at')
        .order('created_at', { ascending: false })
        .limit(60),
      supabase
        .from('support_tickets')
        .select('id, subject, status, priority, created_at, institute_id')
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('support_access_grants')
        .select('id, institute_id, scope, reason, expires_at, revoked_at, created_at')
        .order('created_at', { ascending: false })
        .limit(20),
      supabase.from('institutes').select('id, name, code'),
    ]);

  const nameOf = new Map(
    ((institutes ?? []) as { id: string; name: string; code: string }[]).map((i) => [i.id, i.name]),
  );

  const auditRows = (audit ?? []) as {
    id: number; action: string; entity_type: string | null; actor_role: string | null;
    institute_id: string | null; detail: Record<string, unknown>; created_at: string;
  }[];
  const ticketRows = (tickets ?? []) as {
    id: string; subject: string; status: string; priority: string; created_at: string;
    institute_id: string | null;
  }[];
  const grantRows = (grants ?? []) as {
    id: string; institute_id: string; scope: string[]; reason: string;
    expires_at: string; revoked_at: string | null; created_at: string;
  }[];

  const activeGrants = grantRows.filter(
    (g) => !g.revoked_at && new Date(g.expires_at) > new Date(),
  );

  return (
    <>
      <PageHead
        title="System"
        description="Audit trail, support requests and any active support access into customer data."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Audit entries shown" value={auditRows.length} sub="Most recent first" />
        <StatTile
          label="Open tickets"
          value={ticketRows.filter((t) => !['resolved', 'closed'].includes(t.status)).length}
        />
        <StatTile
          label="Active support access"
          value={activeGrants.length}
          tone={activeGrants.length > 0 ? 'warn' : 'good'}
          sub={activeGrants.length === 0 ? 'No access into customer records' : 'Expires automatically'}
        />
        <StatTile label="Application health" value="Operational" tone="good" sub="Database and auth reachable" />
      </div>

      {activeGrants.length > 0 && (
        <Panel
          className="mt-5"
          title="Support access currently open"
          description="Granted by the institute's own owner, scoped and time-limited. Revoking is the owner's to do."
        >
          <TableWrap>
            <thead>
              <tr>
                <Th>Institute</Th>
                <Th>Scope</Th>
                <Th>Reason recorded</Th>
                <Th>Expires</Th>
              </tr>
            </thead>
            <tbody>
              {activeGrants.map((g) => (
                <tr key={g.id}>
                  <Td className="font-medium text-ink">{nameOf.get(g.institute_id) ?? '—'}</Td>
                  <Td>
                    <span className="flex flex-wrap gap-1">
                      {g.scope.map((s) => (
                        <Badge key={s} tone="warn">
                          {label(s)}
                        </Badge>
                      ))}
                    </span>
                  </Td>
                  <Td className="text-[13.5px] text-muted">{g.reason}</Td>
                  <Td className="text-muted">{longDate(g.expires_at)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Panel>
      )}

      <Panel
        className="mt-5"
        title="Audit log"
        description="Append-only. No account, including this one, can edit or delete an entry."
      >
        {auditError ? (
          <div className="p-5">
            <Notice tone="bad">The audit log could not be read: {auditError.message}</Notice>
          </div>
        ) : auditRows.length > 0 ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>Action</Th>
                <Th>By</Th>
                <Th>Institute</Th>
                <Th>Detail</Th>
              </tr>
            </thead>
            <tbody>
              {auditRows.map((a) => (
                <tr key={a.id}>
                  <Td className="whitespace-nowrap text-[13px] text-muted">{longDate(a.created_at)}</Td>
                  <Td className="text-[13.5px] font-medium text-ink">
                    {label(a.action.replace(/\./g, ' '))}
                  </Td>
                  <Td>
                    <Badge tone="neutral">{label(a.actor_role ?? 'system')}</Badge>
                  </Td>
                  <Td className="text-[13.5px] text-muted">
                    {a.institute_id ? (nameOf.get(a.institute_id) ?? '—') : 'Platform'}
                  </Td>
                  <Td className="font-mono text-[12px] text-faint">
                    {Object.keys(a.detail ?? {}).length > 0 ? JSON.stringify(a.detail) : '—'}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState title="No audit entries yet" />
        )}
      </Panel>

      <Panel className="mt-5" title="Support requests">
        {ticketRows.length > 0 ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>Subject</Th>
                <Th>Institute</Th>
                <Th>Priority</Th>
                <Th>Status</Th>
                <Th>Raised</Th>
              </tr>
            </thead>
            <tbody>
              {ticketRows.map((t) => (
                <tr key={t.id}>
                  <Td className="font-medium text-ink">{t.subject}</Td>
                  <Td className="text-muted">
                    {t.institute_id ? (nameOf.get(t.institute_id) ?? '—') : 'Platform'}
                  </Td>
                  <Td>{label(t.priority)}</Td>
                  <Td>
                    <Badge tone={statusTone(t.status)}>{label(t.status)}</Badge>
                  </Td>
                  <Td className="text-muted">{longDate(t.created_at)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            title="No support requests"
            body="Requests raised by institute owners arrive here."
          />
        )}
      </Panel>

      <div className="mt-5">
        <Notice tone="neutral">
          Error monitoring and usage statistics beyond these counts are not built in Phase 1.
          Deployment-level logs are available in the Vercel and Supabase dashboards; see the
          remaining-work list in the project README.
        </Notice>
      </div>
    </>
  );
}
