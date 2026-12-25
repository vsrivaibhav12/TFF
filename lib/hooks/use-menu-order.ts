'use client';

import { useEffect, useMemo, useState } from 'react';
import { moveInMenu, orderMenu } from '@/lib/services/menu-order';

const KEY = 'tff:menu-order';
const NONE: string[] = [];

/** The menu in the order this person dragged it into, on this computer. */
export function useMenuOrder<T extends { href: string; section?: string }>(usual: T[]) {
  const [saved, setSaved] = useState<string[]>(NONE);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); if (Array.isArray(v)) setSaved(v.filter((x) => typeof x === 'string')); } catch { /* keep the usual order */ }
  }, []);
  const nav = useMemo(() => orderMenu(usual, saved), [usual, saved]);
  const keep = (next: string[]) => { setSaved(next); try { if (next.length) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); } catch { /* not remembered */ } };
  return { nav, changed: saved.length > 0, reset: () => keep(NONE), move: (from: string, onto: string) => { const next = moveInMenu(nav, from, onto); if (next) keep(next); } };
}
