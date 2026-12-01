// Payment claims, part payments and what Tally shows as paid. Pure: no database, no HTTP.
//
// Staff record what they were told was paid (a claim). Only Tally closes a bill. At each sync the amount Tally
// shows as paid is applied to the claims oldest first: covered claims are confirmed, uncovered ones wait and
// are flagged after a few days, and money Tally shows beyond every claim is flagged for acknowledgement.
import { daysBetween } from '@/lib/services/collections-math';

export const GRACE_DAYS = 3;
const TOLERANCE = 1; // one rupee

export type ClaimStatus = 'claimed' | 'confirmed' | 'unposted' | 'mismatch' | 'void';
export type PaidTag = 'none' | 'payment_received' | 'claim_unposted' | 'claim_mismatch';
export type Stage = 'not_sent' | 'sent' | 'following_up' | 'promised' | 'claimed' | 'closed';
export type PayMode = 'cash' | 'bank' | 'upi' | 'cheque' | 'other';

export const PAY_MODES: Array<{ value: PayMode; label: string }> = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'upi', label: 'UPI' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];

export interface BillFacts {
  status: 'open' | 'cleared';
  /** The largest the bill has been. */
  originalAmount: number;
  /** What Tally still shows as open (zero once cleared). */
  openAmount: number;
}

export interface ClaimFact {
  id: string;
  amount: number;
  paidOn: string;
  status: ClaimStatus;
}

export interface ClaimInput {
  amount: number;
  paidOn: string;
  mode: string;
}

const paise = (n: number) => Math.round(n * 100);
const rupees = (p: number) => p / 100;

/** What Tally has taken off the bill so far: the original amount minus what is open, or everything once cleared. */
export function paidInTally(bill: BillFacts): number {
  if (bill.status === 'cleared') return bill.originalAmount;
  return rupees(Math.max(0, paise(bill.originalAmount) - paise(bill.openAmount)));
}

/** How much more can be claimed: the open amount minus claims Tally has not confirmed yet. Never negative. */
export function claimableAmount(bill: BillFacts, claims: ClaimFact[]): number {
  if (bill.status === 'cleared') return 0;
  const pending = claims.filter((c) => c.status === 'claimed' || c.status === 'unposted').reduce((s, c) => s + paise(c.amount), 0);
  return rupees(Math.max(0, paise(bill.openAmount) - pending));
}

export function validateClaim(input: ClaimInput, bill: BillFacts, claims: ClaimFact[], today: string): { ok: true } | { ok: false; error: string } {
  if (bill.status === 'cleared') return { ok: false, error: 'This bill is already cleared in Tally' };
  if (!(input.amount > 0)) return { ok: false, error: 'Enter the amount received' };
  if (!PAY_MODES.some((m) => m.value === input.mode)) return { ok: false, error: 'Choose how it was paid' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn)) return { ok: false, error: 'Enter the date it was received' };
  if (daysBetween(input.paidOn, today) < 0) return { ok: false, error: 'The date received cannot be in the future' };
  const left = claimableAmount(bill, claims);
  if (paise(input.amount) > paise(left)) {
    return { ok: false, error: left > 0 ? `Only ${left.toLocaleString('en-IN')} is left to claim on this bill` : 'The full amount is already claimed' };
  }
  return { ok: true };
}

export interface Reconciled {
  claims: Array<{ id: string; status: ClaimStatus }>;
  tag: PaidTag;
  /** Money Tally shows as paid beyond every confirmed claim. */
  extraPaid: number;
}

/**
 * Apply the amount Tally shows as paid to the claims, oldest first.
 * acknowledgedExtra is the extra amount a person has already acknowledged, so it does not raise the tag again.
 */
export function reconcileClaims(bill: BillFacts, claims: ClaimFact[], today: string, acknowledgedExtra: number): Reconciled {
  const paid = paise(paidInTally(bill));
  const active = claims.filter((c) => c.status !== 'void').sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.id.localeCompare(b.id));

  let cumulative = 0;
  let confirmed = 0;
  const out: Array<{ id: string; status: ClaimStatus }> = [];
  for (const c of active) {
    cumulative += paise(c.amount);
    if (cumulative <= paid + paise(TOLERANCE)) {
      out.push({ id: c.id, status: 'confirmed' });
      confirmed += paise(c.amount);
    } else if (c.status === 'confirmed') {
      out.push({ id: c.id, status: 'mismatch' });
    } else {
      out.push({ id: c.id, status: daysBetween(c.paidOn, today) > GRACE_DAYS ? 'unposted' : 'claimed' });
    }
  }

  const extra = Math.max(0, paid - confirmed);
  let tag: PaidTag = 'none';
  if (extra - paise(acknowledgedExtra) > paise(TOLERANCE)) tag = 'payment_received';
  if (out.some((c) => c.status === 'unposted')) tag = 'claim_unposted';
  if (out.some((c) => c.status === 'mismatch')) tag = 'claim_mismatch';
  return { claims: out, tag, extraPaid: rupees(extra) };
}

export interface TrackingFacts {
  sentOn: string | null;
  followUps: number;
  promiseDate: string | null;
}

/** The workflow stage of a bill, derived from what has been logged. Part payment is shown separately from the stage. */
export function deriveStage(bill: BillFacts, tracking: TrackingFacts, claims: ClaimFact[]): Stage {
  if (bill.status === 'cleared') return 'closed';
  if (claims.some((c) => c.status === 'claimed' || c.status === 'unposted')) return 'claimed';
  if (tracking.promiseDate) return 'promised';
  if (tracking.followUps > 0) return 'following_up';
  if (tracking.sentOn) return 'sent';
  return 'not_sent';
}
