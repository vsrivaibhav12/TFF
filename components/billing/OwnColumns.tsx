import type { ValueChange } from '@/lib/repositories/billing-sheet';
import { fromStored } from '@/lib/services/billing-sheet';
import { showCell } from '@/lib/services/sheet/cells';
import { formatDateIST, formatTimeIST } from '@/lib/utils';

/** A value from one of the firm's own columns, as the sheet shows it. */
export function ownText(kind: ValueChange['kind'], value: string | null, names: Map<string, string>): string {
  if (value === null) return 'Blank';
  return showCell({ kind, options: kind === 'person' ? [...names].map(([v, label]) => ({ value: v, label })) : undefined }, fromStored(kind, value));
}

/** Changes to the firm's own columns, folded away so the follow-ups stay easy to read. */
export function OwnColumnChanges({ changes, names }: { changes: ValueChange[]; names: Map<string, string> }) {
  if (changes.length === 0) return null;
  return (
    <details className="rounded-xl border border-slate-200 p-3 text-sm">
      <summary className="cursor-pointer text-slate-900">{changes.length === 100 ? 'Latest 100 changes' : `${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`} to your own columns</summary>
      <ul className="mt-2 space-y-2">
        {changes.map((c) => (
          <li key={c.id}>
            <span className="text-slate-900">{c.column}: {ownText(c.kind, c.from, names)} to {ownText(c.kind, c.to, names)}</span>
            <span className="block text-xs text-slate-500">{c.by ?? 'Someone'} on {formatDateIST(c.at)}, {formatTimeIST(c.at)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
