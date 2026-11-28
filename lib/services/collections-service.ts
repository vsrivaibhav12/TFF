import { ServiceError } from '@/lib/actions/result';
import type * as Repo from '@/lib/repositories/collection-cases';
import type { AuditEntry } from '@/lib/services/audit-service';
import { statusAfterAttempt, validateAttempt, CLOSED_REASONS, type CaseStatus, type ClosedReason, type Outcome } from '@/lib/services/collections-cases';

// Follow-up cases. Access is enforced by the database (row level security) and by the capability
// check in the actions; this layer holds the rules and writes the audit trail.

export interface CaseRow {
  id: string;
  clientId: string;
  assignedTo: string | null;
  status: CaseStatus;
  amountAtOpen: number;
  nextFollowUpDate: string | null;
  promiseDate: string | null;
  promiseAmount: number | null;
  closedReason: ClosedReason | null;
}

export interface CollectionsDeps {
  repo: typeof Repo;
  audit: (entry: Pick<AuditEntry, 'action' | 'entity_type' | 'entity_id' | 'performed_by' | 'details'>) => Promise<void>;
}

export interface Actor { id: string }

export interface AttemptInput {
  caseId: string;
  channel: string;
  outcome: string;
  note: string;
  promiseDate: string | null;
  promiseAmount: number | null;
  nextFollowUpDate: string | null;
}

export function makeCollectionsService({ repo, audit }: CollectionsDeps) {
  async function caseOrThrow(id: string): Promise<CaseRow> {
    const c = await repo.getCase(id);
    if (!c) throw new ServiceError('Case not found', 'NOT_FOUND');
    return c;
  }

  async function openCase(actor: Actor, input: { clientId: string; assignedTo: string | null; nextFollowUpDate: string | null; amountAtOpen: number }): Promise<string> {
    let id: string;
    try {
      id = await repo.createCase({ ...input, createdBy: actor.id });
    } catch (e: any) {
      if (e?.code === '23505') throw new ServiceError('This client already has an open case', 'CASE_EXISTS');
      throw e;
    }
    await audit({ action: 'collections.open_case', entity_type: 'client', entity_id: input.clientId, performed_by: actor.id, details: { case: id, assigned_to: input.assignedTo, amount: input.amountAtOpen } });
    return id;
  }

  async function logAttempt(actor: Actor, input: AttemptInput): Promise<void> {
    const checked = validateAttempt(input);
    if (!checked.ok) throw new ServiceError(checked.error, 'VALIDATION');
    const c = await caseOrThrow(input.caseId);
    if (c.status === 'closed') throw new ServiceError('This case is closed', 'CASE_CLOSED');

    await repo.insertAttempt({
      caseId: c.id, performedBy: actor.id, channel: input.channel, outcome: input.outcome, note: input.note.trim() || null,
      promiseDate: input.promiseDate, promiseAmount: input.promiseAmount, nextFollowUpDate: input.nextFollowUpDate,
    });

    const patch: { status: CaseStatus; nextFollowUpDate?: string | null; promiseDate?: string | null; promiseAmount?: number | null } = {
      status: statusAfterAttempt(c.status, input.outcome as Outcome),
    };
    if (input.nextFollowUpDate) patch.nextFollowUpDate = input.nextFollowUpDate;
    if (input.outcome === 'promised') { patch.promiseDate = input.promiseDate; patch.promiseAmount = input.promiseAmount; }
    await repo.updateCase(c.id, patch);

    await audit({ action: 'collections.log_attempt', entity_type: 'client', entity_id: c.clientId, performed_by: actor.id, details: { case: c.id, channel: input.channel, outcome: input.outcome, status: patch.status } });
  }

  async function assignCase(actor: Actor, input: { caseId: string; assignedTo: string | null }): Promise<void> {
    const c = await caseOrThrow(input.caseId);
    if (c.status === 'closed') throw new ServiceError('This case is closed', 'CASE_CLOSED');
    await repo.updateCase(c.id, { assignedTo: input.assignedTo });
    await audit({ action: 'collections.assign_case', entity_type: 'client', entity_id: c.clientId, performed_by: actor.id, details: { case: c.id, old: c.assignedTo, new: input.assignedTo } });
  }

  async function closeCase(actor: Actor, input: { caseId: string; reason: ClosedReason }): Promise<void> {
    if (!CLOSED_REASONS.some((r) => r.value === input.reason)) throw new ServiceError('Choose why the case is closed', 'VALIDATION');
    const c = await caseOrThrow(input.caseId);
    if (c.status === 'closed') throw new ServiceError('This case is already closed', 'CASE_CLOSED');
    await repo.closeCase(c.id, input.reason);
    await audit({ action: 'collections.close_case', entity_type: 'client', entity_id: c.clientId, performed_by: actor.id, details: { case: c.id, reason: input.reason } });
  }

  /** Close every open case whose client Tally shows as fully paid (the money arrived). Returns how many were closed. */
  async function closePaidCases(actor: Actor, paidClientIds: Set<string>): Promise<number> {
    const open = await repo.listOpenCases();
    let closed = 0;
    for (const c of open) {
      if (!paidClientIds.has(c.clientId)) continue;
      await repo.closeCase(c.id, 'paid');
      await audit({ action: 'collections.auto_close_case', entity_type: 'client', entity_id: c.clientId, performed_by: actor.id, details: { case: c.id } });
      closed += 1;
    }
    return closed;
  }

  return { openCase, logAttempt, assignCase, closeCase, closePaidCases };
}

export type CollectionsService = ReturnType<typeof makeCollectionsService>;
