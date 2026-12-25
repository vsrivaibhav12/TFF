'use client';

import * as React from 'react';
import { DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { GripVertical, LayoutDashboard, MoreHorizontal, Plus, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { movePanel, nudgePanel, placePanels, ZONES, type BoardLayout, type Zone } from '@/lib/services/home-board';
import { cn } from '@/lib/utils';

export interface HomePanel { id: string; title: string; zone: Zone; node: React.ReactNode }

const ZONE_NAME: Record<Zone, string> = { top: 'Full width, top', main: 'Wide column', side: 'Narrow column', bottom: 'Full width, bottom' };

/** The panels of a home page. Each can be dragged to another place or hidden, and stays that way on this computer. */
export function HomeBoard({ id, panels }: { id: string; panels: HomePanel[] }) {
  const key = `tff:home:${id}`;
  const [saved, setSaved] = React.useState<BoardLayout | null>(null);
  const [arranging, setArranging] = React.useState(false);
  const [held, setHeld] = React.useState<string | null>(null);
  React.useEffect(() => { try { setSaved(JSON.parse(localStorage.getItem(key) ?? 'null')); } catch { /* keep the usual layout */ } }, [key]);

  const layout = placePanels(saved, panels);
  const byId = new Map(panels.map((p) => [p.id, p]));
  const save = (next: BoardLayout | null) => {
    setSaved(next);
    try { if (next) localStorage.setItem(key, JSON.stringify(next)); else localStorage.removeItem(key); } catch { /* not remembered */ }
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function drop(e: DragEndEvent) {
    setHeld(null);
    const to = e.over?.data.current as { zone: Zone; before: string | null } | undefined;
    if (to) save(movePanel(layout, String(e.active.id), to.zone, to.before));
  }

  const zone = (z: Zone, className?: string) => (layout[z].length > 0 || held) && (
    <div className={cn('min-w-0 space-y-4', className)}>
      {layout[z].map((pid, i) => {
        const p = byId.get(pid)!;
        return (
          <Panel key={pid} panel={p} zone={z} held={held} arranging={arranging} first={i === 0} last={i === layout[z].length - 1}
            onNudge={(d) => save(nudgePanel(layout, pid, d))} onMove={(to) => save(movePanel(layout, pid, to))} />
        );
      })}
      {held && <End zone={z} />}
    </div>
  );

  const main = zone('main', layout.side.length > 0 || held ? 'lg:col-span-7' : 'lg:col-span-12');
  const side = zone('side', layout.main.length > 0 || held ? 'lg:col-span-5' : 'lg:col-span-12');
  return (
    <DndContext id={`home-${id}`} sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e) => setHeld(String(e.active.id))} onDragCancel={() => setHeld(null)} onDragEnd={drop}>
      <div className="space-y-4">
        {zone('top')}
        {(main || side) && <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">{main}{side}</div>}
        {zone('bottom')}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500">
          {layout.hidden.map((pid) => (
            <Button key={pid} size="sm" variant="outline" className="h-8 border-dashed text-xs" onClick={() => save(movePanel(layout, pid, byId.get(pid)!.zone))} aria-label={`Show ${byId.get(pid)!.title}`}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{byId.get(pid)!.title}
            </Button>
          ))}
          <span className="ml-auto flex items-center gap-1">
            {saved && <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => save(null)}><RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />Usual layout</Button>}
            <Button size="sm" variant="ghost" className="h-8 text-xs" aria-pressed={arranging} onClick={() => setArranging((v) => !v)}><LayoutDashboard className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{arranging ? 'Done arranging' : 'Arrange Home'}</Button>
          </span>
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {held && <div className="inline-flex items-center gap-2 rounded-xl border border-teal-600 bg-white px-3 py-2 text-sm font-medium text-slate-900 shadow-xl"><GripVertical className="h-4 w-4 text-slate-400" aria-hidden="true" />{byId.get(held)?.title}</div>}
      </DragOverlay>
    </DndContext>
  );
}

function Panel({ panel: p, zone, held, arranging, first, last, onNudge, onMove }: { panel: HomePanel; zone: Zone; held: string | null; arranging: boolean; first: boolean; last: boolean; onNudge: (step: 1 | -1) => void; onMove: (to: Zone | 'hidden') => void }) {
  const { setNodeRef, listeners, setActivatorNodeRef } = useDraggable({ id: p.id });
  const drop = useDroppable({ id: `on:${p.id}`, data: { zone, before: p.id }, disabled: held === p.id });
  const [menu, setMenu] = React.useState(false);
  return (
    <div ref={(el) => { setNodeRef(el); drop.setNodeRef(el); }} className={cn('group/panel relative rounded-2xl', held === p.id && 'opacity-40', arranging && 'ring-1 ring-teal-600/30')} data-panel={p.id}>
      {drop.isOver && <div className="absolute -top-2.5 left-0 right-0 z-20 h-1 rounded-full bg-teal-600" aria-hidden="true" />}
      {p.node}
      <div className={cn('absolute -top-3 left-1/2 z-10 flex -translate-x-1/2 items-center rounded-full border border-[#E8EAEE] bg-white shadow-card transition-opacity focus-within:opacity-100', arranging || menu ? 'opacity-100' : 'pointer-events-none opacity-0 focus-within:pointer-events-auto md:group-hover/panel:pointer-events-auto md:group-hover/panel:opacity-100')}>
        <button ref={setActivatorNodeRef} {...listeners} type="button" tabIndex={-1} aria-hidden="true" title={`Drag to move ${p.title}`} className="flex h-6 w-7 cursor-grab touch-none items-center justify-center text-slate-400 hover:text-slate-700"><GripVertical className="h-3.5 w-3.5 rotate-90" /></button>
        <Popover open={menu} onOpenChange={setMenu}>
          <PopoverTrigger asChild><button type="button" aria-label={`Move or hide ${p.title}`} className="flex h-6 w-7 items-center justify-center rounded-full text-slate-400 hover:text-slate-700"><MoreHorizontal className="h-3.5 w-3.5" /></button></PopoverTrigger>
          <PopoverContent align="center" className="w-48 p-1.5">
            {[
              ...(first ? [] : [{ label: 'Move up', run: () => onNudge(-1) }]),
              ...(last ? [] : [{ label: 'Move down', run: () => onNudge(1) }]),
              ...ZONES.filter((z) => z !== zone).map((z) => ({ label: ZONE_NAME[z], run: () => onMove(z) })),
              { label: 'Hide', run: () => onMove('hidden') },
            ].map((o) => <button key={o.label} type="button" onClick={() => { setMenu(false); o.run(); }} className="block w-full rounded-lg px-2.5 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50 focus:bg-slate-50 focus:outline-none">{o.label}</button>)}
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

/** Below the last panel of a place, while something is being dragged. */
function End({ zone }: { zone: Zone }) {
  const { setNodeRef, isOver } = useDroppable({ id: `end:${zone}`, data: { zone, before: null } });
  return <div ref={setNodeRef} className={cn('rounded-2xl border border-dashed px-4 py-3 text-center text-xs', isOver ? 'border-teal-600 bg-teal-50 text-teal-700' : 'border-slate-300 text-slate-500')}>{ZONE_NAME[zone]}</div>;
}
