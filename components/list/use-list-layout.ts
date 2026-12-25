'use client';

import * as React from 'react';
import { clearTableLayout, getStorageKey, LAYOUT_EVENT, readStoredLayout, writeTableLayout } from '@/components/ui/table-enhancements/use-table-prefs';
import { fromLayout, toLayout, type ListColumn, type ListLayout, type ListStart } from '@/lib/services/list-layout';
import type { TableLayout } from '@/lib/services/saved-views';

const NOTHING: TableLayout = { order: [], visible: {} };

/** How this person has a list laid out on this computer. The first render uses the page's own layout, as the server did. */
export function useListLayout(listId: string, columns: ListColumn[], start: ListStart) {
  const [saved, setSaved] = React.useState<TableLayout>(NOTHING);
  React.useEffect(() => {
    const reload = () => setSaved(readStoredLayout(listId));
    const onEvent = (e: Event) => { if ((e as CustomEvent).detail?.tableId === listId) reload(); };
    const onStorage = (e: StorageEvent) => { if (e.key === getStorageKey(listId)) reload(); };
    reload();
    window.addEventListener(LAYOUT_EVENT, onEvent);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(LAYOUT_EVENT, onEvent); window.removeEventListener('storage', onStorage); };
  }, [listId]);

  const layout = React.useMemo(() => toLayout(saved, columns, start), [saved, columns, start]);
  const latest = React.useRef(layout);
  React.useEffect(() => { latest.current = layout; }, [layout]);
  const change = (part: Partial<ListLayout>) => {
    const next = { ...latest.current, ...part };
    latest.current = next;
    writeTableLayout(listId, fromLayout(next, columns));
  };
  const changed = saved.order.length > 0 || Object.keys(saved.visible).length > 0 || !!saved.list;
  return { layout, change, changed, reset: () => clearTableLayout(listId) };
}
