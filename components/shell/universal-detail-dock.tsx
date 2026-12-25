'use client';

import { useDockState, useDockActions, type DockItem } from '@/lib/state/dock-state';
import { Suspense, useState, useEffect, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { X, ArrowLeft, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { neighbour, useDockList } from '@/lib/state/dock-list';
import { getTaskDockData, getClientDockData, getTeamMemberDockData } from '@/lib/actions/dock-data';
import TaskDetailShell from '@/components/tasks/task-detail-shell';
import ClientPage from '@/components/clients/client-page';
import TeamDetailShell from '@/components/team/team-detail-shell';
import useSWR from 'swr';
import { ResizeEdge } from './resize-edge';
import { ENABLE_STREAMED_DOCK } from '@/lib/flags';
import { cn } from '@/lib/utils';

const fetchers = {
  task: getTaskDockData,
  client: getClientDockData,
  team: getTeamMemberDockData,
};

type TaskDockData = NonNullable<Extract<Awaited<ReturnType<typeof getTaskDockData>>, { success: true }>['data']>;
type ClientDockData = NonNullable<Extract<Awaited<ReturnType<typeof getClientDockData>>, { success: true }>['data']>;
type TeamDockData = NonNullable<Extract<Awaited<ReturnType<typeof getTeamMemberDockData>>, { success: true }>['data']>;

export function UniversalDetailDock() {
  const stack = useDockState();
  const { push, pop, clear } = useDockActions();
  const list = useDockList();
  const topItem = stack[stack.length - 1];
  const isStacked = stack.length > 1;
  const openTask = topItem?.type === 'task' ? topItem.id : null;
  // Opened from a list on a wide screen, a task sits beside it: no dimming, and the list stays usable.
  const beside = openTask !== null && !isStacked && list.includes(openTask);

  useEffect(() => {
    if (!beside) return;
    document.documentElement.setAttribute('data-dock-beside', '');
    return () => document.documentElement.removeAttribute('data-dock-beside');
  }, [beside]);

  // Up and down (or J and K) move through the list. J and K open the first task when none is open.
  useEffect(() => {
    if (list.length === 0) return;
    const step = (d: 1 | -1) => {
      const id = neighbour(list, openTask, d);
      if (id && id !== openTask) {
        push({ type: 'task', id });
        document.getElementById(`task-row-${id}`)?.scrollIntoView({ block: 'nearest' });
      }
    };
    const onArrow = (e: KeyboardEvent) => {
      if (!beside || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      const el = document.activeElement as HTMLElement | null;
      if (el?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="listbox"], [role="combobox"], [role="menu"]')) return;
      e.preventDefault();
      step(e.key === 'ArrowDown' ? 1 : -1);
    };
    const onNavigate = (e: Event) => {
      if (topItem && !beside) return;
      step((e as CustomEvent).detail?.direction === 'up' ? -1 : 1);
    };
    window.addEventListener('keydown', onArrow);
    window.addEventListener('shortcut:navigate', onNavigate);
    return () => { window.removeEventListener('keydown', onArrow); window.removeEventListener('shortcut:navigate', onNavigate); };
  }, [list, openTask, beside, topItem, push]);

  if (!topItem) return null;
  const at = openTask ? list.indexOf(openTask) : -1;


  return (
    <>
      <div
        role="button"
        tabIndex={-1}
        aria-label="Close detail panel"
        className={cn('fixed inset-0 z-[100] bg-[#0B2F2D]/35 backdrop-blur-[2px] transition-opacity', beside && 'xl:hidden')}
        onClick={clear}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); clear(); } }}
      />
      <div
        className={cn(
          'tff-side-panel fixed right-0 top-0 bottom-0 z-[101] flex w-full max-w-full flex-col border-l border-[#E8EAEE] bg-white shadow-[0_30px_70px_-20px_rgba(11,47,45,0.45)] transition-transform duration-200 ease-out',
          topItem.type === 'task' ? 'md:w-[var(--pane-w,540px)]' : 'md:w-[50vw] md:min-w-[640px] md:max-w-[90vw]',
          beside && 'is-beside xl:bottom-4 xl:right-7 xl:top-[76px] xl:z-30 xl:w-[min(var(--pane-w,456px),50vw)] xl:overflow-hidden xl:rounded-2xl xl:border xl:shadow-card',
        )}
        style={{ transform: 'translateX(0)' }}
      >
        {topItem.type === 'task' && <ResizeEdge edge="left" name="--pane-w" min={400} max={860} start={456} label="Drag to resize the panel" className="hidden md:block" />}
        <div className="h-14 flex items-center justify-between px-4 border-b border-[#E8EAEE] bg-white shrink-0">
          <div className="flex items-center gap-2">
            {isStacked && (
              <button 
                onClick={pop}
                className="h-8 w-8 flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500 transition-colors"
                title="Go back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <span className="text-sm font-semibold text-slate-900">
              {{ task: 'Task', client: 'Client', team: 'Team member' }[topItem.type] ?? topItem.type}
            </span>
          </div>
          <div className="flex items-center gap-1">
          {beside && (
            <>
              <span className="mr-1 text-xs tabular-nums text-slate-500">{at + 1} of {list.length}</span>
              {([-1, 1] as const).map((d) => {
                const id = neighbour(list, openTask, d);
                const Icon = d === 1 ? ChevronDown : ChevronUp;
                return (
                  <button key={d} type="button" disabled={!id} onClick={() => id && push({ type: 'task', id })} aria-label={d === 1 ? 'Next task' : 'Previous task'} title={d === 1 ? 'Next task (down arrow)' : 'Previous task (up arrow)'}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35">
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </>
          )}
          <button 
            onClick={clear}
            className="h-8 w-8 flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-600 transition-colors"
            title="Close"
            aria-label="Close panel"
          >
            <X className="h-4 w-4" />
          </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto overflow-x-hidden relative">
          {ENABLE_STREAMED_DOCK ? (
            <Suspense fallback={<PanelSkeleton />}>
              <DockPanelAsync item={topItem} />
            </Suspense>
          ) : (
            <DockPanelLegacy item={topItem} />
          )}
        </div>
      </div>
    </>
  );
}

function PanelSkeleton() {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-slate-500" />
    </div>
  );
}

function DockPanelAsync({ item }: { item: DockItem }) {
  const prefix = usePathnamePrefix();
  const fetcher = fetchers[item.type] as (id: string) => Promise<any>;

  const { data, error, mutate } = useSWR(
    ['dock', item.type, item.id],
    () => fetcher(item.id),
    { revalidateOnFocus: false }
  );

  if (error) return <div className="p-6 text-center text-sm text-red-500">{error.message || 'Failed to load'}</div>;
  if (!data) return <PanelSkeleton />;
  if (!data.success) return <div className="p-6 text-center text-sm text-red-500">{data.error || 'Failed to load'}</div>;

  // After any change inside the panel (status, notes, flags, work logs) refetch the panel's data.
  // Without this the cached copy stayed stale and the panel looked as if nothing had happened.
  return renderPanel(item.type, data.data, prefix, () => { void mutate(); }, item.mode === 'edit');
}

function DockPanelLegacy({ item }: { item: DockItem }) {
  const prefix = usePathnamePrefix();
  const [taskData, setTaskData] = useState<TaskDockData | null>(null);
  const [clientData, setClientData] = useState<ClientDockData | null>(null);
  const [teamData, setTeamData] = useState<TeamDockData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey(k => k + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setTaskData(null);
    setClientData(null);
    setTeamData(null);

    async function load() {
      try {
        if (item.type === 'task') {
          const res = await getTaskDockData(item.id);
          if (!active) return;
          if (res.success) setTaskData(res.data);
          else setError(res.error || 'Failed to load task');
        } else if (item.type === 'client') {
          const res = await getClientDockData(item.id);
          if (!active) return;
          if (res.success) setClientData(res.data);
          else setError(res.error || 'Failed to load client');
        } else if (item.type === 'team') {
          const res = await getTeamMemberDockData(item.id);
          if (!active) return;
          if (res.success) setTeamData(res.data);
          else setError(res.error || 'Failed to load team member');
        } else {
          setError(`Unknown type: ${item.type}`);
        }
      } catch (e: any) {
        if (active) setError(e.message || 'Failed to load');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [item, refreshKey]);

  if (loading) return <PanelSkeleton />;
  if (error) return <div className="p-6 text-center text-sm text-red-500">{error}</div>;

  return renderPanel(item.type, taskData ?? clientData ?? teamData, prefix, refresh, item.mode === 'edit');
}

function usePathnamePrefix() {
  const pathname = usePathname();
  return pathname.startsWith('/team') ? '/team' : '/admin';
}

function renderPanel(type: string, data: any, prefix: string, onRefresh?: () => void, startInEdit = false) {
  if (type === 'task' && data?.task) {
    return (
      <div className="px-2 md:px-4 py-4 min-h-full">
        <TaskDetailShell
          key={`${data.task.id}${startInEdit ? ':edit' : ''}`}
          task={data.task}
          activity={data.activity}
          previousPerson={data.previousPerson ?? null}
          notes={data.notes}
          team={data.team}
          steps={data.steps}
          cfDefs={data.cfDefs}
          cfValues={data.cfValues}
          allLabels={data.allLabels}
          assignedLabels={data.assignedLabels}
          workdone={data.workdone}
          subServices={data.subServices ?? []}
          taskTemplates={data.taskTemplates ?? []}
          currentUserId={data.currentUserId}
          canEdit={data.canEdit ?? false}
          canEditSteps={data.canEditSteps ?? false}
          canDelete={data.canDelete ?? false}
          isAdmin={data.isAdmin ?? false}
          canAssign={data.canAssign ?? false}
          canVerify={data.canVerify ?? false}
          clientGstFrequency={data.clientGstFrequency ?? null}
          registrations={data.registrations}
          startInEdit={startInEdit}
          basePath={`${prefix}/tasks`}
          isModal={true}
          onRefresh={onRefresh}
        />
      </div>
    );
  }

  if (type === 'client' && data?.client) {
    return (
      <div className="min-h-full px-4 py-4">
        <ClientPage key={data.client.id} data={data} isModal />
      </div>
    );
  }

  if (type === 'team' && data?.user) {
    return (
      <div className="px-2 md:px-4 py-4 min-h-full">
        <TeamDetailShell
          user={data.user}
          caps={data.caps}
          templates={data.templates}
          teamList={data.teamList}
          activeTemplate={data.activeTemplate}
          isDiverged={data.isDiverged}
          canPromote={data.canPromote}
          canDemote={data.canDemote}
          basePath={`${prefix}/team`}
          isModal={true}
        />
      </div>
    );
  }

  return <div className="p-6 text-sm text-slate-500">View for {type} not implemented yet.</div>;
}
