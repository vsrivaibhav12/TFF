'use client';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { RegistrationChoice } from '@/lib/services/gst-registrations';

const MAIN = 'main';

/** Which of a client's GST registrations a task is for. `null` is the main one. */
export function RegistrationSelect({ choices, value, onChange, className }: { choices: RegistrationChoice[]; value: string | null; onChange: (id: string | null) => void; className?: string }) {
  return (
    <Select value={value ?? MAIN} onValueChange={(v) => onChange(v === MAIN ? null : v)}>
      <SelectTrigger className={className} aria-label="GST registration"><SelectValue /></SelectTrigger>
      <SelectContent>
        {choices.map((c) => <SelectItem key={c.id ?? MAIN} value={c.id ?? MAIN}>{c.name} <span className="tabular-nums text-slate-500">{c.gstin}</span></SelectItem>)}
      </SelectContent>
    </Select>
  );
}
