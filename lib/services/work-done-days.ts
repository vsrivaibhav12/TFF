// Times of work done entries. Pure.

/** A time as the clock in India shows it, for a time field: "09:46". */
export function clockIST(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(/Z$|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}Z`) : iso;
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(11, 16);
}

/** Where the next entry starts: when the day's latest entry ended (its start plus its minutes if no end was given), else at check-in, else nine. */
export function nextStart(entries: Array<{ started_at: string | null; ended_at: string | null; duration_minutes: number }>, checkIn: string | null): string {
  const ends = entries.flatMap((e) => {
    if (e.ended_at) return [clockIST(e.ended_at)];
    return e.started_at ? [clockIST(new Date(new Date(e.started_at).getTime() + e.duration_minutes * 60_000))] : [];
  }).sort();
  return ends[ends.length - 1] ?? (checkIn ? clockIST(checkIn) : '09:00');
}
