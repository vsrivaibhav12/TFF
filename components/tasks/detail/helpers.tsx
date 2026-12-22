/** A label with a read-only value, used in the task panel's details grid. */
export function ReadField({ label, children }: { label: string; children: import('react').ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 text-[11.5px] text-slate-500">{label}</div>
      <div className="text-[13px] font-medium text-slate-900">{children}</div>
    </div>
  );
}

export function fmtHM(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
