'use client';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { TrackerColumn } from '@/lib/services/tracker-rules';

const CLEAR = '__clear';

/** The right control for each kind of column. Files have their own. */
export function ValueInput({ column, value, onChange, people }: { column: TrackerColumn; value: string; onChange: (v: string) => void; people: Record<string, string> }) {
  const list = column.kind === 'choice' ? column.options.map((o) => [o, o] as const)
    : column.kind === 'yesno' ? [['Yes', 'Yes'], ['No', 'No']] as const
    : column.kind === 'person' ? Object.entries(people) : null;
  if (list) {
    return (
      <Select value={value} onValueChange={(v) => onChange(v === CLEAR ? '' : v)}>
        <SelectTrigger className="h-9 text-sm" aria-label={column.name}><SelectValue placeholder="Choose" /></SelectTrigger>
        <SelectContent>{list.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}{value && <SelectItem value={CLEAR}>Clear</SelectItem>}</SelectContent>
      </Select>
    );
  }
  return <Input type={column.kind === 'date' ? 'date' : 'text'} inputMode={column.kind === 'amount' ? 'decimal' : undefined} value={value} onChange={(e) => onChange(e.target.value)} aria-label={column.name} maxLength={500} className="h-9" />;
}
