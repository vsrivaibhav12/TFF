// Who to remind at the end of the working day: people who checked in today and have not checked out. Pure.

export interface TodayLog { userId: string; status: string | null; checkIn: string | null; checkOut: string | null }

/** Reminders are not sent on Sundays or on a listed holiday, when nobody is expected to check in or out. */
export function isReminderDay(date: string, holidayDates: string[], weeklyOffs: number[]): boolean {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (dow === 0 || weeklyOffs.includes(dow)) return false;
  return !holidayDates.includes(date);
}

/** Ids of people who are in (present or working from home) with a check-in and no check-out. */
export function peopleToRemind(logs: TodayLog[]): string[] {
  const out = new Set<string>();
  for (const l of logs) {
    if ((l.status === 'present' || l.status === 'work_from_home') && l.checkIn && !l.checkOut) out.add(l.userId);
  }
  return [...out];
}
