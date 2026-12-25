'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { ChevronRight, Clock, LogOut, User } from 'lucide-react';
import { ICONS } from './nav-icons';
import type { NavItem } from './nav-icons';
import { useEffect, useState, useMemo } from 'react';
import { getRecentItems, type RecentItem } from '@/lib/state/recent-items';
import { DockLink } from './dock-link';
import { HoverLink } from '@/components/ui/hover-link';
import useSWR from 'swr';
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors, type Modifier } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ResizeEdge } from './resize-edge';
import { InitialsAvatar } from '@/components/ui/initials-avatar';

/** Set-up screens, opened now and then: these sections start closed so the daily ones fit without scrolling. */
const CLOSED_AT_FIRST = new Set(['Firm', 'Admin']);
const SECTIONS_KEY = 'tff:sidebar-sections';

type NavCounts = { approvals?: number; tasks?: number; compliance?: number; billing?: number };

/** The count beside a menu item: late work in red, things waiting on someone in amber. */
export function navBadge(href: string, counts: NavCounts | undefined): { count: number; tone: 'bad' | 'warn'; label: string } | null {
  const [count, tone, label] =
    href.endsWith('/approvals') ? [counts?.approvals, 'warn', 'waiting'] as const
    : href.endsWith('/tasks') ? [counts?.tasks, 'bad', 'overdue'] as const
    : href.endsWith('/compliance') ? [counts?.compliance, 'bad', 'overdue'] as const
    : href.endsWith('/billing') ? [counts?.billing, 'warn', 'follow-ups due'] as const
    : [0, 'warn', ''] as const;
  return count ? { count, tone, label } : null;
}

interface PersistentSidebarProps {
  role: 'admin' | 'team';
  nav: NavItem[];
  user: { full_name: string | null; email: string };
  onLogout: () => void;
  onMove: (from: string, onto: string) => void;
  /** Set when the order was changed. */
  onReset?: () => void;
}


/** Home (`/admin`, `/team`) is active only on its own page, never on child routes. */
export function isNavActive(pathname: string, href: string, role: string): boolean {
  if (href === `/${role}`) return pathname === href;
  return pathname === href || pathname.startsWith(href + '/');
}

function getModuleRecentType(pathname: string, role: string): string | null {
  const prefix = `/${role}`;
  if (pathname.startsWith(`${prefix}/clients`)) return 'client';
  if (pathname.startsWith(`${prefix}/tasks`)) return 'task';
  if (pathname.startsWith(`${prefix}/team`)) return 'team';
  return null;
}

/** Letting go of a dragged item is also a click on its link, which must not open the page. */
const noClick = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
const allowClicks = () => { setTimeout(() => window.removeEventListener('click', noClick, true), 50); };
const upAndDown: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/** A menu item that can be dragged within its section. A plain click still opens it. */
function Movable({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id });
  return <div ref={setNodeRef} {...listeners} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn(isDragging && 'relative z-10 opacity-80')}>{children}</div>;
}

export function PersistentSidebar({ role, nav, user, onLogout, onMove, onReset }: PersistentSidebarProps) {
  const pathname = usePathname();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  // What the person chose, by section; a section they never touched follows its default.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try { setChosen(JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? '{}')); } catch { /* keep the defaults */ }
  }, []);
  const [recent, setRecent] = useState<RecentItem[]>([]);
  // What needs attention behind each menu item; refreshed every three minutes.
  const { data: counts } = useSWR<NavCounts>(
    '/api/nav-counts',
    (url: string) => fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})),
    { refreshInterval: 180_000, revalidateOnFocus: false },
  );

  const recentType = useMemo(() => getModuleRecentType(pathname, role), [pathname, role]);

  useEffect(() => {
    if (recentType) {
      setRecent(getRecentItems(recentType));
    } else {
      setRecent([]);
    }
  }, [recentType, pathname]);

  /** A section is open if chosen so, or by default; the one holding the current page always is. */
  const isOpen = (g: { section?: string; items: NavItem[] }) =>
    !g.section || g.items.some((n) => isNavActive(pathname, n.href, role)) || (chosen[g.section] ?? !CLOSED_AT_FIRST.has(g.section));

  function toggleSection(section: string, open: boolean) {
    const next = { ...chosen, [section]: open };
    setChosen(next);
    try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)); } catch { /* not remembered */ }
  }

  // Group nav items by section
  const groups: { section?: string; items: NavItem[] }[] = [];
  let currentGroup: { section?: string; items: NavItem[] } | null = null;

  nav.forEach((item) => {
    if (item.section) {
      if (!currentGroup || currentGroup.section !== item.section) {
        currentGroup = { section: item.section, items: [] };
        groups.push(currentGroup);
      }
      currentGroup.items.push(item);
    } else {
      if (!currentGroup || currentGroup.section !== undefined) {
        currentGroup = { items: [] };
        groups.push(currentGroup);
      }
      currentGroup.items.push(item);
    }
  });

  return (
    <aside className="hidden md:flex fixed left-0 top-0 bottom-0 w-[var(--menu-w,232px)] bg-gradient-to-b from-white to-[#FAFCFC] border-r border-[#E8EAEE] z-40 flex-col">
      {/* Logo */}
      <div className="tff-sidebar-brand h-[60px] flex items-center px-[18px] shrink-0">
        <Link href={`/${role}`} className="flex items-center gap-2">
          <Image src="/logo.png" width={140} height={28} className="h-7 w-auto object-contain" alt="" priority />
          <span className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900">Fiscal Fulcrum</span>
        </Link>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-2 space-y-1">
        <DndContext id="menu" sensors={sensors} collisionDetection={closestCenter} modifiers={[upAndDown]} onDragStart={() => window.addEventListener('click', noClick, true)} onDragCancel={allowClicks} onDragEnd={(e) => { allowClicks(); if (e.over && e.over.id !== e.active.id) onMove(String(e.active.id), String(e.over.id)); }}>
        {groups.map((group, gi) => (
          <div key={group.section ?? `ungrouped-${gi}`}>
            {group.section ? (
              <button
                onClick={() => toggleSection(group.section!, !isOpen(group))}
                aria-expanded={isOpen(group)}
                className="w-full flex items-center gap-1 px-5 pt-3.5 pb-1 text-[11.5px] font-medium text-slate-500 hover:text-slate-700 transition-colors"
              >
                {group.section}
                <ChevronRight className={cn('ml-auto h-3 w-3 transition-transform', isOpen(group) && 'rotate-90')} />
              </button>
            ) : null}
            {isOpen(group) && (
              <SortableContext items={group.items.map((n) => n.href)} strategy={verticalListSortingStrategy}>
              <div className="space-y-0.5 px-2.5">
                {group.items.map((n) => {
                  const Icon = ICONS[n.icon] ?? ICONS.layout;
                  const active = isNavActive(pathname, n.href, role);
                  const badge = navBadge(n.href, counts);
                  return (
                    <Movable key={n.href} id={n.href}>
                    <HoverLink
                      draggable={false}
                      href={n.href}
                      className={cn(
                        'flex items-center gap-2.5 rounded-[10px] px-2.5 py-[7px] text-[13.5px] font-medium transition-colors',
                        active
                          ? 'bg-gradient-to-r from-[#DDF3EF] to-[#EFF9F7] text-[#0B6B62] shadow-[inset_0_0_0_1px_rgba(13,148,136,0.12)]'
                          : 'text-slate-600 hover:bg-[#F1F5F5] hover:text-slate-900'
                      )}
                    >
                      <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-teal-600' : 'text-slate-400')} />
                      <span className="truncate">{n.label}</span>
                      {badge && (
                        <span className={cn('ml-auto min-w-[22px] rounded-full px-1.5 py-px text-center text-[11.5px] font-semibold tabular-nums', badge.tone === 'bad' ? 'bg-[#FDECEC] text-[#DC2626]' : 'bg-[#FDF3DC] text-[#A16207]')} title={`${badge.count} ${badge.label}`} aria-label={`${badge.count} ${badge.label}`}>
                          {badge.count > 999 ? '999+' : badge.count}
                        </span>
                      )}
                    </HoverLink>
                    </Movable>
                  );
                })}
              </div>
              </SortableContext>
            )}
          </div>
        ))}
        </DndContext>
        {onReset && <button type="button" onClick={onReset} className="mx-5 mt-2 text-xs text-slate-500 hover:text-slate-900">Usual menu order</button>}

        {/* Recent items */}
        {recent.length > 0 && recentType && (
          <div className="px-2 pt-3">
            <div className="px-2 py-1 text-xs font-medium text-slate-500">Recents</div>
            <div className="space-y-0.5 mt-1">
              {recent.map((item) => (
                <DockLink
                  key={item.id}
                  item={{ type: recentType as any, id: item.id }}
                  href={`/${role}/${recentType}s/${item.id}`}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-[12px] text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-colors truncate"
                >
                  <Clock className="h-3 w-3 text-slate-500 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </DockLink>
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* User */}
      <div className="flex shrink-0 items-center gap-2 border-t border-[#E8EAEE] px-4 py-3">
        <InitialsAvatar name={user.full_name ?? user.email} size="md" />
        <div className="min-w-0 flex-1 truncate text-xs font-medium text-slate-900" title={user.email}>{user.full_name || user.email}</div>
        <Link href="/account/notifications" aria-label="Account" title="Account" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
          <User className="h-4 w-4" />
        </Link>
        <button type="button" onClick={onLogout} aria-label="Sign out" title="Sign out" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
          <LogOut className="h-4 w-4" />
        </button>
      </div>
      <ResizeEdge edge="right" name="--menu-w" min={190} max={340} start={232} label="Drag to resize the menu" />
    </aside>
  );
}
