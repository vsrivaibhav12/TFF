import { z } from 'zod';

/** What the Log work form accepts. The end time may be empty, as long as the minutes are given. */
export const workDoneFormSchema = z.object({
  client_id: z.string().optional(),
  task_id: z.string().optional(),
  work_date: z.string(),
  start_time: z.string().optional(),
  end_time: z.string().optional(),
  duration_minutes: z.coerce.number().int().positive('Add an end time or the minutes'),
  note: z.string().min(3, 'Please describe what you did'),
});
export type WorkDoneForm = z.infer<typeof workDoneFormSchema>;
/** Before validation: the minutes arrive as whatever the input holds. */
export type WorkDoneFormInput = z.input<typeof workDoneFormSchema>;

export const minutesBetween = (start?: string, end?: string): number => {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return eh * 60 + em - (sh * 60 + sm);
};

/** The form's times as they are saved: India time, and nothing at all for a time left empty. */
export const formTimes = (d: Pick<WorkDoneForm, 'work_date' | 'start_time' | 'end_time'>) => ({
  started_at: d.start_time ? `${d.work_date}T${d.start_time}:00+05:30` : undefined,
  ended_at: d.end_time ? `${d.work_date}T${d.end_time}:00+05:30` : undefined,
});
