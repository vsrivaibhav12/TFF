import { describeEvent } from '@/lib/services/billing-view';
import { formatDateIST } from '@/lib/utils';
import type { EventRow } from '@/lib/repositories/billing';

/** The whole story of a client or a bill, newest first. Nothing here can be edited. */
export function HistoryTimeline({ events, showBill }: { events: EventRow[]; showBill: boolean }) {
  if (events.length === 0) return <p className="text-sm text-zinc-500">Nothing has been logged yet.</p>;
  return (
    <ol className="space-y-3 border-l border-zinc-200 pl-4">
      {events.map((e) => (
        <li key={e.id} className="relative space-y-0.5">
          <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-teal-600" aria-hidden="true" />
          <div className="text-sm text-zinc-900">
            {describeEvent(e)}
            {showBill && e.reference && <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600">{e.reference}</span>}
          </div>
          {e.eventType === 'follow_up' && e.outcome === 'promised' && e.promiseDate && (
            <div className="text-xs text-zinc-500">Promised date {formatDateIST(e.promiseDate)}</div>
          )}
          {e.note && <div className="text-sm text-zinc-500">{e.note}</div>}
          <div className="text-xs text-zinc-400">{e.performedByName ?? 'Someone'} on {formatDateIST(e.occurredOn)}</div>
        </li>
      ))}
    </ol>
  );
}
