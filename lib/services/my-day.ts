// What one person should act on today: their tasks due, their bill follow-ups and approvals. Pure.
import type { BillItem } from '@/lib/services/billing-view';
import { daysBetween } from '@/lib/services/collections-math';

export interface MyDayTask { id: string; title: string; status: string; client: string; when: string; late: boolean; stuck: boolean; sub_services?: { name: string } | null; client_gst_registrations?: { gstin: string; label: string | null } | null }
export interface MyDayBill { ledgerGuid: string; reference: string; clientName: string; openAmount: number; sent: boolean; when: string; late: boolean }
/** Everything this person has with one client, so it can be dealt with in one sitting. */
export interface MyDayClient { clientId: string | null; name: string; tasks: MyDayTask[]; bills: MyDayBill[]; /** What the bills listed come to. */ open: number; late: boolean }
export interface MyDay { userId: string; /** My own work, one entry per client. */ clients: MyDayClient[]; clientCount: number; taskCount: number; billCount: number; approvals: number; /** Finished tasks that wait for this person's check. */ toCheck: number; /** Clients whose bill follow-ups are due with nobody assigned, largest first. */ pickUp: MyDayClient[]; pickUpCount: number; /** The bills behind them. */ unheld: number; /** Tracker stages that name this person and are ready for them. */ stages: MyDayStage[] }
export interface MyDayStage { subServiceId: string; service: string; stageId: string; stage: string; count: number }

type TaskIn = { id: string; client_id?: string | null; title: string; status: string; due_date?: string | null; is_stuck?: boolean | null; clients?: unknown; sub_services?: unknown; client_gst_registrations?: { gstin: string; label: string | null } | null };

const clientOf = (t: TaskIn): { id: string | null; name: string } => {
  const one = (Array.isArray(t.clients) ? t.clients[0] : t.clients) as { id?: string; business_name?: string } | null | undefined;
  return { id: t.client_id ?? one?.id ?? null, name: one?.business_name ?? '' };
};

function when(dateIso: string, todayIso: string): string {
  const d = daysBetween(dateIso, todayIso); // positive when the date has passed
  if (d === 0) return 'due today';
  if (d === 1) return 'due yesterday';
  if (d > 1) return `${d} days late`;
  return d === -1 ? 'due tomorrow' : `due in ${-d} days`;
}

/**
 * Tasks due within `soonDays`, latest first, and the open bills this person holds whose follow-up is due or whose
 * promise was missed, put together by client. Bills nobody holds are kept apart, so it is clear they are not yet anyone's.
 */
export function buildMyDay(input: { userId: string; todayIso: string; tasks: TaskIn[]; bills: BillItem[]; approvals: number; toCheck?: number; stages?: MyDayStage[]; limit?: number; soonDays?: number }): MyDay {
  const { userId, todayIso, approvals, toCheck = 0, stages = [], limit = 6, soonDays = 7 } = input;
  const tasks = input.tasks
    .filter((t) => (t.status === 'pending' || t.status === 'in_progress') && t.due_date && daysBetween(todayIso, t.due_date) <= soonDays)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  const due = input.bills.filter((b) => b.status === 'open' && (b.promiseMissed || b.followUpState === 'overdue' || b.followUpState === 'today'));
  const bills = due
    .filter((b) => b.assignedTo === userId)
    .sort((a, b) => Number(b.promiseMissed) - Number(a.promiseMissed) || (a.nextFollowUpDate ?? '').localeCompare(b.nextFollowUpDate ?? ''));
  const mine: Entry[] = [
    ...tasks.map((t): Entry => { const c = clientOf(t); return { clientId: c.id, name: c.name, due: t.due_date!, task: toTask(t, c.name, todayIso) }; }),
    ...bills.map((b): Entry => ({ clientId: b.clientId, name: b.clientName, due: b.promiseMissed ? '' : b.nextFollowUpDate ?? todayIso, bill: toBill(b, todayIso) })),
  ];
  const clients = byClient(mine);
  const unheld = due.filter((b) => !b.assignedTo);
  const pickUp = byClient(unheld.map((b) => ({ clientId: b.clientId, name: b.clientName, due: b.nextFollowUpDate ?? '', bill: toBill(b, todayIso) }))).sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
  return {
    userId, approvals, toCheck, stages, unheld: unheld.length, taskCount: tasks.length, billCount: bills.length,
    clients: clients.slice(0, limit), clientCount: clients.length, pickUp: pickUp.slice(0, limit), pickUpCount: pickUp.length,
  };
}

interface Entry { clientId: string | null; name: string; /** Sorts the clients: the most pressing item decides. */ due: string; task?: MyDayTask; bill?: MyDayBill }

/** One entry per client, matched by id and never by name, the most pressing first. */
function byClient(entries: Entry[]): MyDayClient[] {
  const map = new Map<string, MyDayClient & { due: string }>();
  for (const e of entries) {
    const key = e.clientId ?? 'none';
    const c = map.get(key) ?? { clientId: e.clientId, name: e.name || 'No client', tasks: [], bills: [], open: 0, late: false, due: e.due };
    if (e.task) c.tasks.push(e.task);
    if (e.bill) { c.bills.push(e.bill); c.open = Math.round((c.open + e.bill.openAmount) * 100) / 100; }
    c.late ||= !!(e.task?.late || e.bill?.late);
    if (e.due < c.due) c.due = e.due;
    map.set(key, c);
  }
  return [...map.values()].sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name)).map(({ due: _due, ...c }) => c);
}

const toTask = (t: TaskIn, client: string, todayIso: string): MyDayTask => ({
  id: t.id, title: t.title, status: t.status, client, when: when(t.due_date!, todayIso), late: t.due_date! < todayIso, stuck: !!t.is_stuck,
  client_gst_registrations: t.client_gst_registrations ?? null,
  sub_services: ((Array.isArray(t.sub_services) ? t.sub_services[0] : t.sub_services) ?? null) as { name: string } | null,
});
const toBill = (b: BillItem, todayIso: string): MyDayBill => ({
  ledgerGuid: b.ledgerGuid, reference: b.reference, clientName: b.clientName, openAmount: b.openAmount, sent: b.stage !== 'not_sent',
  when: b.promiseMissed ? 'promise missed' : `follow-up ${when(b.nextFollowUpDate ?? todayIso, todayIso)}`, late: b.promiseMissed || b.followUpState === 'overdue',
});
