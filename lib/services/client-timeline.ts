// One client's story in one list: tasks, bills, work, DSC and changes to the client itself. Pure.
import { describeClientChange, describeTaskActivity, type ActivityTone } from '@/lib/services/activity-words';
import { describeEvent } from '@/lib/services/billing-view';
import type { FirmSettings } from '@/lib/services/firm-settings';
import type { EventRow } from '@/lib/repositories/billing';
import type { ClientBill, ClientTaskEvent, ClientWork } from '@/lib/repositories/client-overview';

export type TimelineKind = 'task' | 'bill' | 'work' | 'dsc' | 'client';
export interface TimelineItem { id: string; kind: TimelineKind; at: string; title: string; detail?: string; who?: string | null; tone: ActivityTone; taskId?: string }

export interface TimelineInput {
  tasks: ClientTaskEvent[];
  bills: ClientBill[];
  billEvents: EventRow[];
  /** The firm's own names for outcomes and channels. */
  lists?: FirmSettings;
  work: ClientWork[];
  dsc: Array<{ id: string; holder_name: string; issued_date: string | null; expiry_date: string }>;
  changes: Array<{ id: string; action: string; performed_at: string; performed_by?: { full_name?: string | null } | Array<{ full_name?: string | null }> | null }>;
}

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
export function hoursText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}
const day = (iso: string) => iso.slice(0, 10);
const istDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
// Something recorded on the day it happened keeps its time; something entered later sits on the day it happened.
const when = (occurredOn: string, createdAt: string) => (istDay(createdAt) === day(occurredOn) ? createdAt : day(occurredOn));

const BILL_TONE: Record<string, ActivityTone> = { sent: 'accent', follow_up: 'warn', claim: 'good', dispute: 'bad', claim_void: 'bad' };

export function buildClientTimeline(input: TimelineInput, todayIso: string): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (const t of input.tasks) {
    const w = describeTaskActivity(t);
    items.push({ id: `t${t.id}`, kind: 'task', at: t.at, title: t.taskName, detail: w.text, tone: w.tone, who: t.who, taskId: t.taskId });
  }
  for (const b of input.bills) {
    if (b.billDate) items.push({ id: `b${b.reference}|${b.billDate}`, kind: 'bill', at: day(b.billDate), title: `Bill ${b.reference} raised`, detail: rupees(b.originalAmount), tone: 'info' });
  }
  for (const e of input.billEvents) {
    items.push({ id: `e${e.id}`, kind: 'bill', at: when(e.occurredOn, e.createdAt), title: describeEvent(e, input.lists), detail: [e.reference && `Bill ${e.reference}`, e.note].filter(Boolean).join(' · ') || undefined, tone: BILL_TONE[e.eventType] ?? 'mute', who: e.performedByName });
  }
  for (const w of input.work) {
    items.push({ id: `w${w.id}`, kind: 'work', at: when(w.date, w.createdAt), title: `${hoursText(w.minutes)} of work${w.taskName ? ` on ${w.taskName}` : ''}`, detail: w.note ?? undefined, tone: 'mute', who: w.who });
  }
  for (const d of input.dsc) {
    if (d.issued_date) items.push({ id: `d${d.id}i`, kind: 'dsc', at: day(d.issued_date), title: 'DSC issued', detail: d.holder_name, tone: 'accent' });
    if (day(d.expiry_date) <= todayIso) items.push({ id: `d${d.id}x`, kind: 'dsc', at: day(d.expiry_date), title: 'DSC expired', detail: d.holder_name, tone: 'bad' });
  }
  for (const c of input.changes) {
    const w = describeClientChange(c.action);
    const by = Array.isArray(c.performed_by) ? c.performed_by[0] : c.performed_by;
    items.push({ id: `c${c.id}`, kind: 'client', at: c.performed_at, title: w.text, tone: w.tone, who: by?.full_name ?? null });
  }
  // A date with no time sorts at the start of its day in India.
  const ms = (at: string) => new Date(at.length === 10 ? `${at}T00:00:00+05:30` : at).getTime();
  return items.sort((a, b) => ms(b.at) - ms(a.at) || a.id.localeCompare(b.id));
}
