// What one person should act on today: their tasks due, their bill follow-ups and approvals. Pure.
import type { BillItem } from '@/lib/services/billing-view';
import { daysBetween } from '@/lib/services/collections-math';

export interface MyDayTask { id: string; title: string; status: string; client: string; when: string; late: boolean; stuck: boolean; sub_services?: { name: string } | null; client_gst_registrations?: { gstin: string; label: string | null } | null }
export interface MyDayBill { ledgerGuid: string; reference: string; clientName: string; openAmount: number; sent: boolean; when: string; late: boolean }
export interface MyDay { userId: string; tasks: MyDayTask[]; taskCount: number; bills: MyDayBill[]; billCount: number; approvals: number; /** Finished tasks that wait for this person's check. */ toCheck: number; /** Follow-ups due on bills nobody holds. */ unheld: number; /** Tracker stages that name this person and are ready for them. */ stages: MyDayStage[] }
export interface MyDayStage { subServiceId: string; service: string; stageId: string; stage: string; count: number }

type TaskIn = { id: string; title: string; status: string; due_date?: string | null; is_stuck?: boolean | null; clients?: unknown; sub_services?: unknown; client_gst_registrations?: { gstin: string; label: string | null } | null };

const clientName = (c: unknown): string => {
  const one = (Array.isArray(c) ? c[0] : c) as { business_name?: string } | null | undefined;
  return one?.business_name ?? '';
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
 * promise was missed. Bills nobody holds are only counted, so two people never chase the same client by accident.
 */
export function buildMyDay(input: { userId: string; todayIso: string; tasks: TaskIn[]; bills: BillItem[]; approvals: number; toCheck?: number; stages?: MyDayStage[]; limit?: number; soonDays?: number }): MyDay {
  const { userId, todayIso, approvals, toCheck = 0, stages = [], limit = 5, soonDays = 7 } = input;
  const tasks = input.tasks
    .filter((t) => (t.status === 'pending' || t.status === 'in_progress') && t.due_date && daysBetween(todayIso, t.due_date) <= soonDays)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  const due = input.bills.filter((b) => b.status === 'open' && (b.promiseMissed || b.followUpState === 'overdue' || b.followUpState === 'today'));
  const bills = due
    .filter((b) => b.assignedTo === userId)
    .sort((a, b) => Number(b.promiseMissed) - Number(a.promiseMissed) || (a.nextFollowUpDate ?? '').localeCompare(b.nextFollowUpDate ?? ''));
  return {
    userId, approvals, toCheck, stages, unheld: due.filter((b) => !b.assignedTo).length, taskCount: tasks.length, billCount: bills.length,
    tasks: tasks.slice(0, limit).map((t) => ({
      id: t.id, title: t.title, status: t.status, client: clientName(t.clients), when: when(t.due_date!, todayIso), late: t.due_date! < todayIso, stuck: !!t.is_stuck,
      client_gst_registrations: t.client_gst_registrations ?? null,
      sub_services: ((Array.isArray(t.sub_services) ? t.sub_services[0] : t.sub_services) ?? null) as { name: string } | null,
    })),
    bills: bills.slice(0, limit).map((b) => ({
      ledgerGuid: b.ledgerGuid, reference: b.reference, clientName: b.clientName, openAmount: b.openAmount, sent: b.stage !== 'not_sent',
      when: b.promiseMissed ? 'promise missed' : `follow-up ${when(b.nextFollowUpDate ?? todayIso, todayIso)}`, late: b.promiseMissed || b.followUpState === 'overdue',
    })),
  };
}
