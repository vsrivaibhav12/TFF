'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

interface Props {
  /** The edge of the panel that is dragged. */
  edge: 'left' | 'right';
  /** The style variable that holds the width, also the name it is remembered under. */
  name: '--menu-w' | '--pane-w';
  min: number;
  max: number;
  start: number;
  label: string;
  className?: string;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

/** The draggable edge of the menu or the side panel. Double-click puts the width back. */
export function ResizeEdge({ edge, name, min, max, start, label, className }: Props) {
  const key = `tff:width${name}`;
  const [width, setWidth] = React.useState(start);
  const from = React.useRef<{ x: number; w: number } | null>(null);

  const apply = React.useCallback((w: number | null) => {
    if (w === null) document.documentElement.style.removeProperty(name);
    else document.documentElement.style.setProperty(name, `${w}px`);
    setWidth(w ?? start);
  }, [name, start]);
  const keep = (w: number | null) => {
    apply(w);
    try { if (w === null) localStorage.removeItem(key); else localStorage.setItem(key, String(w)); } catch { /* not remembered */ }
  };
  React.useLayoutEffect(() => {
    try { const w = Number(localStorage.getItem(key)); if (w) apply(clamp(w, min, max)); } catch { /* keep the usual width */ }
  }, [key, min, max, apply]);

  const at = (x: number) => clamp(from.current!.w + (edge === 'right' ? x - from.current!.x : from.current!.x - x), min, max);
  const end = (e: React.PointerEvent) => { if (!from.current) return; const w = at(e.clientX); const moved = w !== from.current.w; from.current = null; if (moved) keep(w); };
  /* eslint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions -- a separator that can be moved is meant to take focus and keys (ARIA window splitter) */
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={width} tabIndex={0} title={`${label}. Double-click for the usual width`}
      className={cn('absolute inset-y-0 z-10 w-1.5 cursor-col-resize touch-none transition-colors hover:bg-teal-600/40 focus:outline-none focus-visible:bg-teal-600/60', edge === 'right' ? 'right-0' : 'left-0', className)}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, w: e.currentTarget.parentElement!.offsetWidth }; }}
      onPointerMove={(e) => { if (from.current) apply(at(e.clientX)); }}
      onPointerUp={end} onPointerCancel={end}
      onDoubleClick={() => keep(null)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault(); e.stopPropagation();
        keep(clamp(width + ((e.key === 'ArrowRight') === (edge === 'right') ? 16 : -16), min, max));
      }} />
  );
}
