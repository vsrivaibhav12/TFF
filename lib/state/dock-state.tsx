'use client';
import { createContext, useContext, useState, useEffect, useCallback, ReactNode, useRef, useMemo, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { getDockList } from '@/lib/state/dock-list';

export interface DockItem {
  type: 'task' | 'client' | 'team';
  id: string;
  /** 'edit' opens the panel with the edit form showing. */
  mode?: 'view' | 'edit';
}

export type DockState = DockItem[];

export interface DockActions {
  push: (item: DockItem) => void;
  pop: () => void;
  clear: () => void;
}

const DockStateContext = createContext<DockState | undefined>(undefined);
const DockActionsContext = createContext<DockActions | undefined>(undefined);

function parseDockQuery(value: string | null): DockItem | null {
  if (!value) return null;
  const [type, ...rest] = value.split(':');
  const id = rest.join(':'); // allow IDs with colons
  if (!type || !id) return null;
  const validTypes: DockItem['type'][] = ['task', 'client', 'team'];
  if (!validTypes.includes(type as DockItem['type'])) return null;
  return { type: type as DockItem['type'], id };
}

export function DockProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<DockState>([]);
  const current = useRef<DockState>([]);
  current.current = stack;
  const isUserAction = useRef(false);

  // The address changes without asking the server for the page again: opening a panel changes nothing on the list behind it.
  const apply = useCallback((next: DockState, replace = false) => {
    const params = new URLSearchParams(window.location.search);
    const before = params.get('dock');
    const top = next[next.length - 1];
    if (top) params.set('dock', `${top.type}:${top.id}`);
    else params.delete('dock');
    current.current = next;
    setStack(next);
    if (params.get('dock') === before) return;
    isUserAction.current = true;
    const query = params.toString();
    window.history[replace ? 'replaceState' : 'pushState'](null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, []);

  const push = useCallback((item: DockItem) => {
    const prev = current.current;
    const top = prev[prev.length - 1];
    // Another task from the list behind the panel takes its place, so "back" does not walk through every task looked at.
    const swap = item.type === 'task' && top?.type === 'task' && getDockList().includes(item.id);
    apply(swap ? [item] : [...prev, item], swap);
  }, [apply]);

  const pop = useCallback(() => apply(current.current.slice(0, -1)), [apply]);
  const clear = useCallback(() => { if (current.current.length > 0) apply([]); }, [apply]);

  const actions = useMemo<DockActions>(() => ({ push, pop, clear }), [push, pop, clear]);

  return (
    <DockStateContext.Provider value={stack}>
      <DockActionsContext.Provider value={actions}>
        {children}
        {/* Reading the address skips prerendering up to the nearest Suspense, so it gets its own: the page stays in the HTML. */}
        <Suspense fallback={null}>
          <DockUrlSync setStack={setStack} isUserAction={isUserAction} />
        </Suspense>
      </DockActionsContext.Provider>
    </DockStateContext.Provider>
  );
}

/**
 * Reads the URL `?dock=` query and syncs it to the dock stack.
 * Kept as a separate child so that changes to unrelated query params
 * do not re-render the DockProvider or the rest of the app tree.
 */
function DockUrlSync({
  setStack,
  isUserAction,
}: {
  setStack: React.Dispatch<React.SetStateAction<DockState>>;
  isUserAction: React.MutableRefObject<boolean>;
}) {
  const searchParams = useSearchParams();

  useEffect(() => {
    if (isUserAction.current) {
      isUserAction.current = false;
      return;
    }
    const dockQuery = searchParams.get('dock');
    const item = parseDockQuery(dockQuery);
    setStack((prev) => {
      const top = prev[prev.length - 1];
      if (!item && prev.length === 0) return prev;
      if (item && top && top.type === item.type && top.id === item.id) return prev;
      return item ? [item] : [];
    });
  }, [searchParams, setStack, isUserAction]);

  return null;
}

export function useDockState() {
  const context = useContext(DockStateContext);
  if (context === undefined) throw new Error('useDockState must be used within DockProvider');
  return context;
}

export function useDockActions() {
  const context = useContext(DockActionsContext);
  if (context === undefined) {
    return { push: () => {}, pop: () => {}, clear: () => {} };
  }
  return context;
}
