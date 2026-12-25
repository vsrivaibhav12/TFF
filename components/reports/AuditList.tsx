import { DataList } from '@/components/list/DataList';
import { FullText } from '@/components/list/FullText';
import { Badge } from '@/components/ui/badge';
import { dayIST, formatDateIST, formatTimeIST } from '@/lib/utils';

interface AuditRow { id: string; action: string; entity_type: string | null; entity_id: string | null; details: unknown; performed_at: string; users_profile: { full_name: string | null; email: string | null } | null }

/** Audit entries of one page, for both workspaces. */
export function AuditList({ entries, total }: { entries: AuditRow[]; /** On every page. */ total?: number }) {
  return (
    <DataList id="audit" label="Audit trail" noun={{ one: 'entry', many: 'entries' }} of={total} empty="No audit entries. Privileged actions will appear here once recorded."
      columns={[
        { id: 'action', label: 'Action', kind: 'text', width: 200, fixed: true },
        { id: 'entity', label: 'Entity', kind: 'text', width: 140 },
        { id: 'entity_id', label: 'Entity id', kind: 'reference', width: 100 },
        { id: 'actor', label: 'Actor', kind: 'text', width: 150 },
        { id: 'email', label: 'Email', kind: 'text', width: 190, off: true },
        { id: 'when', label: 'When', kind: 'date', width: 180, group: true },
        { id: 'detail', label: 'Detail', kind: 'reference', width: 280, grow: true },
      ]}
      rows={entries.map((r) => {
        const detail = r.details ? JSON.stringify(r.details) : null;
        return {
          id: r.id,
          values: { action: r.action, entity: r.entity_type, entity_id: r.entity_id?.slice(0, 8) ?? null, actor: r.users_profile?.full_name ?? null, email: r.users_profile?.email ?? null, when: dayIST(new Date(r.performed_at)), detail },
          sorts: { when: r.performed_at },
          cells: {
            action: <Badge variant="outline" className="font-mono text-xs">{r.action}</Badge>,
            when: <span className="whitespace-nowrap">{formatDateIST(r.performed_at)}, {formatTimeIST(r.performed_at)}</span>,
            detail: <FullText text={detail} mono />,
          },
        };
      })} />
  );
}
