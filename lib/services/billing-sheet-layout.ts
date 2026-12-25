// How the billing sheet is laid out: the shared rules with what this sheet starts with. Pure.
import { normalizeLayout, type LayoutRules, type SheetLayout } from '@/lib/services/sheet/layout';
import { HIDDEN_AT_FIRST } from '@/lib/services/billing-sheet';

/** Facts about the client stay hidden until someone asks for them. */
export const BILLING_LAYOUT: LayoutRules = { hidden: HIDDEN_AT_FIRST, groupBy: ['client', 'group', 'person', 'stage'], askFirst: 'client:' };
export const normalizeSheetLayout = (raw: unknown): SheetLayout => normalizeLayout(raw, BILLING_LAYOUT);
