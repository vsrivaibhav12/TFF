// At each Tally sync: compare what people said was paid with what Tally now shows. Pure.
import { reconcileClaims, type ClaimStatus } from '@/lib/services/billing-claims';
import type { BillInput, ClaimInput, TrackingInput } from '@/lib/services/billing-view';

export interface ClaimUpdate {
  claimId: string;
  ledgerGuid: string;
  reference: string;
  clientId: string;
  from: ClaimStatus;
  to: ClaimStatus;
  amount: number;
}

/** The claims whose status changes because of this sync. Void claims are never touched. */
export function planClaimUpdates(input: { asOf: string; bills: BillInput[]; claims: ClaimInput[]; tracking: TrackingInput[] }): ClaimUpdate[] {
  const ack = new Map(input.tracking.map((t) => [`${t.ledgerGuid}|${t.reference}`, t.acknowledgedExtra]));
  const claimsByBill = new Map<string, ClaimInput[]>();
  for (const c of input.claims) {
    if (c.status === 'void') continue;
    const k = `${c.ledgerGuid}|${c.reference}`;
    claimsByBill.set(k, [...(claimsByBill.get(k) ?? []), c]);
  }
  const out: ClaimUpdate[] = [];
  for (const bill of input.bills) {
    const key = `${bill.ledgerGuid}|${bill.reference}`;
    const claims = claimsByBill.get(key);
    if (!claims) continue;
    const rec = reconcileClaims(
      { status: bill.status, originalAmount: bill.originalAmount, openAmount: bill.openAmount },
      claims.map((c) => ({ id: c.id, amount: c.amount, paidOn: c.paidOn, status: c.status })),
      input.asOf,
      ack.get(key) ?? 0,
    );
    for (const r of rec.claims) {
      const was = claims.find((c) => c.id === r.id)!;
      if (was.status !== r.status) {
        out.push({ claimId: r.id, ledgerGuid: bill.ledgerGuid, reference: bill.reference, clientId: bill.clientId, from: was.status, to: r.status, amount: was.amount });
      }
    }
  }
  return out;
}

export const CLAIM_EVENT_NOTE: Partial<Record<ClaimStatus, string>> = {
  confirmed: 'Tally now shows this payment',
  unposted: 'Not in Tally yet, more than 3 days after it was received',
  mismatch: 'Tally no longer shows this payment',
  claimed: 'Waiting for Tally to show this payment',
};
