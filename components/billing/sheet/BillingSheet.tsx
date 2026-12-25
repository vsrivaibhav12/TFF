'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { IndianRupee } from 'lucide-react';
import { ColumnDialog } from '@/components/sheet/ColumnDialog';
import { Sheet } from '@/components/sheet/Sheet';
import type { SheetApi } from '@/components/sheet/use-saving';
import { Button } from '@/components/ui/button';
import { createBillColumnAction, saveSheetRowsAction, undoSheetRowsAction, updateBillColumnAction } from '@/lib/actions/billing-sheet';
import { checkPlanned, isTracking, makeValueOf, sheetColumns, usableInFormulas, withValues, type BillColumn, type ClientColumn, type SheetRow } from '@/lib/services/billing-sheet';
import { BILL_IMPORT } from '@/lib/services/billing-sheet-import';
import { BILLING_LAYOUT } from '@/lib/services/billing-sheet-layout';
import type { RowResult, UndoInput } from '@/lib/services/billing-sheet-service';
import type { SheetView } from '@/lib/services/sheet/layout';
import type { Edit, RowSaved } from '@/lib/services/sheet/rows';

export interface BillingSheetProps {
  rows: SheetRow[];
  /** The server's clock when the rows were read. */
  readAt: number;
  custom: BillColumn[];
  clientColumns: ClientColumn[];
  /** What the age bands are called. */
  bands: Record<string, string>;
  people: Array<{ value: string; label: string }>;
  views: SheetView[];
  meId: string;
  isAdmin: boolean;
  canManage: boolean;
  today: string;
  /** The Billing list. The sheet is at /sheet below it. */
  base: string;
  api?: SheetApi<SheetRow>;
}

/** A bill is saved whole or not at all, and is undone from its history entry, so its answer is put in the sheet's terms here. */
function toSaved(x: RowResult, sent?: { row: SheetRow; edits: Edit[] }): RowSaved {
  const base = { id: x.id, now: x.now, problems: x.problems, by: x.by, at: x.at };
  if (x.status === 'clash') return { ...base, clashed: (sent?.edits ?? []).map((e) => e.columnId).filter((c) => !x.problems.some((p) => p.columnId === c)).concat(sent ? [] : ['*']) };
  if (x.status !== 'saved' || !x.editId || !sent) return { ...base, clashed: [] };
  const undo: UndoInput = {
    ledgerGuid: sent.row.ledgerGuid, reference: sent.row.reference, editId: x.editId, tracking: x.tracking,
    values: sent.edits.filter((e) => e.columnId in x.now && !isTracking(e.columnId)).map((e) => ({ columnId: e.columnId, value: e.seen, seen: x.now[e.columnId] })),
  };
  return { ...base, clashed: [], undo };
}
const API: SheetApi<SheetRow> = {
  async save(rows) {
    const r = await saveSheetRowsAction({ rows: rows.map(({ row, edits }) => ({ ledgerGuid: row.ledgerGuid, reference: row.reference, edits })) });
    const sent = new Map(rows.map((x) => [x.row.id, x]));
    return r.success ? { ...r, data: r.data.map((x) => toSaved(x, sent.get(x.id))) } : r;
  },
  async undo(steps) {
    const r = await undoSheetRowsAction({ rows: steps });
    return r.success ? { ...r, data: r.data.map((x) => toSaved(x)) } : r;
  },
};

const COLUMN_API = { create: createBillColumnAction, update: updateBillColumnAction };
const NOUN = { one: 'bill', many: 'bills' };
const SEARCH_IN = ['client', 'group', 'bill'];

export default function BillingSheet(props: BillingSheetProps) {
  const { people, meId, isAdmin, canManage, today, base, clientColumns, bands } = props;
  const router = useRouter();
  const [custom, setCustom] = React.useState(props.custom);
  const columns = React.useMemo(() => sheetColumns(custom, clientColumns, people, canManage, bands), [custom, clientColumns, people, canManage, bands]);
  const valueOf = React.useMemo(() => makeValueOf(custom, today), [custom, today]);
  const open = (row: SheetRow, payment = false) => router.push(`${base}/sheet?bill=${encodeURIComponent(row.id)}${payment ? '&act=payment' : ''}`, { scroll: false });

  return (
    <Sheet
      label="Outstanding bills" noun={NOUN} which="open" rows={props.rows} readAt={props.readAt} columns={columns} cellOf={valueOf} apply={withValues} api={props.api ?? API}
      canChange={canManage} meId={meId} isAdmin={isAdmin} today={today} people={people}
      scope="billing" layoutRules={BILLING_LAYOUT} views={props.views} viewHint={bands.d90_plus} viewNote="Each person still sees only their own bills." memory={`tff-billing-sheet:${meId}`}
      searchIn={SEARCH_IN} searchHint="Client, group or bill" nameOf={(r) => `bill ${r.reference}`} titleOf={(r) => [r.reference, String(r.values.client ?? '')]}
      check={(cells, rows) => checkPlanned(cells, rows, custom, people.map((x) => x.value), today)}
      importing={{ rules: BILL_IMPORT, about: 'Lines are matched to open bills by bill number, and by client name if the file has it. No bill is ever created.' }}
      own={{
        columns: custom,
        dialog: (edit, all, close, closed) => (
          <ColumnDialog column={edit === 'new' ? null : custom.find((c) => c.id === edit.id) ?? null} usable={usableInFormulas(all.filter((c) => !c.id.startsWith('client:')))} api={COLUMN_API}
            about="Everyone who can see the billing sheet sees it, and people who manage billing can fill it in." onClose={close} onClosed={closed}
            onSaved={(c) => setCustom((l) => (l.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? c : x)) : [...l, c]))} />
        ),
      }}
      onOpen={(r) => open(r)}
      actions={(current) => canManage && <Button size="sm" disabled={!current} onClick={() => { if (current) open(current, true); }}><IndianRupee className="mr-1 h-4 w-4" />Record payment{current ? ` for ${current.reference}` : ''}</Button>}
      help="Grey headings come from Tally or are worked out." fileName="billing"
    />
  );
}
