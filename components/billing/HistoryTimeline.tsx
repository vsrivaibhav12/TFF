import { describeSheetEvent } from '@/lib/services/billing-sheet';
import { describeEvent } from '@/lib/services/billing-view';
import type { FirmSettings } from '@/lib/services/firm-settings';
import { formatDateIST, formatTimeIST } from '@/lib/utils';
import type { EventRow } from '@/lib/repositories/billing';

/** The whole story of a client or a bill, newest first. Nothing here can be edited. */
export function HistoryTimeline({ events, showBill, lists }: { events: EventRow[]; showBill: boolean; lists: FirmSettings }) {
  if (events.length === 0) return <p className="text-sm text-slate-500">Nothing has been logged yet.</p>;
  return (
    <ol className="space-y-3 border-l border-slate-200 pl-4">
      {events.map((e) => (
        <li key={e.id} className="relative space-y-0.5">
          <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-teal-600" aria-hidden="true" />
          <div className="text-sm text-slate-900">
            {describeSheetEvent(e) ?? describeEvent(e, lists)}
            {showBill && e.reference && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">{e.reference}</span>}
          </div>
          {e.eventType === 'follow_up' && e.outcome === 'promised' && e.promiseDate && (
            <div className="text-xs text-slate-500">Promised date {formatDateIST(e.promiseDate)}</div>
          )}
          {e.note && <div className="text-sm text-slate-500">{e.note}</div>}
          <div className="text-xs text-slate-500">{typeof e.data?.rule === 'string' ? `The rule "${e.data.rule}"` : e.performedByName ?? 'Someone'} on {formatDateIST(e.occurredOn)}{formatDateIST(e.createdAt) === formatDateIST(e.occurredOn) ? `, ${formatTimeIST(e.createdAt)}` : ''}</div>
        </li>
      ))}
    </ol>
  );
}
