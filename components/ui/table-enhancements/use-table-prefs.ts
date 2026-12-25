'use client';

import { normalizeLayout, type TableLayout } from '@/lib/services/saved-views';
import type { TableDensity } from './table-toolbar';

// Where this browser keeps how each list is laid out. The list itself is components/list/DataList.tsx.

interface TablePrefs {
  columns: Record<string, boolean>;
  density?: TableDensity;
  order?: string[];
  list?: TableLayout['list'];
}

export const LAYOUT_EVENT = 'tff:table-prefs';

export function getStorageKey(tableId: string): string {
  return `tff:table-prefs:${tableId}`;
}

function loadPrefs(tableId: string): TablePrefs | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getStorageKey(tableId));
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return null;
}

function savePrefs(tableId: string, prefs: TablePrefs) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getStorageKey(tableId), JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

/** What this browser has stored for a table, without any page defaults. Empty when nothing was ever changed. */
export function readStoredLayout(tableId: string): TableLayout {
  const saved = loadPrefs(tableId);
  if (!saved) return { order: [], visible: {} };
  return normalizeLayout({ order: saved.order ?? [], visible: saved.columns ?? {}, density: saved.density, list: saved.list });
}

/** Applies a layout (for example from a saved view) and tells any open table to reload it. */
export function writeTableLayout(tableId: string, layout: TableLayout) {
  savePrefs(tableId, { columns: layout.visible, order: layout.order, density: layout.density, list: layout.list });
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(LAYOUT_EVENT, { detail: { tableId } }));
}

/** Forgets how a list was laid out, so it opens as the page made it. */
export function clearTableLayout(tableId: string) {
  try { localStorage.removeItem(getStorageKey(tableId)); } catch { /* nothing was kept */ }
  window.dispatchEvent(new CustomEvent(LAYOUT_EVENT, { detail: { tableId } }));
}
