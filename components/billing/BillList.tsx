'use client';

import * as React from 'react';
import { DataList, type ListRow } from '@/components/list/DataList';
import { useBulkBills } from '@/components/billing/BulkBills';
import type { ListColumn, ListStart } from '@/lib/services/list-layout';

const NOUN = { one: 'bill', many: 'bills' };

/** Bills as a list. Its ticks are the ones of the BulkBills around it, which two lists on one tab share. */
export function BillList({ id, columns, rows, start, empty, actionsWidth }: { id: string; actionsWidth?: number; columns: ListColumn[]; rows: ListRow[]; start?: ListStart; empty?: string }) {
  const bulk = useBulkBills();
  const own = React.useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const selected = React.useMemo(() => new Set([...(bulk?.picked ?? [])].filter((k) => own.has(k))), [bulk?.picked, own]);
  const onSelect = (next: Set<string>) => bulk?.set(new Set([...[...bulk.picked].filter((k) => !own.has(k)), ...next]));
  return <DataList id={id} label="Bills" noun={NOUN} columns={columns} rows={rows} start={start} empty={empty} actionsWidth={actionsWidth} fileName="bills" heights={{ compact: 46, comfortable: 58 }} selected={bulk ? selected : undefined} onSelect={onSelect} />;
}
