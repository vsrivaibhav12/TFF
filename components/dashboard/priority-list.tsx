'use client';

import Link from 'next/link';
import { cn, dueLabel, displayTaskName } from '@/lib/utils';
import { ArrowRight, Inbox, Play, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { transitionTaskAction } from '@/lib/actions/tasks';
import { PriorityPill } from '@/components/tasks/task-cells';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';

interface Task {
  id: string;
  title: string;
  status: string;
  priority?: string | null;
  due_date?: string | null;
  clients?: { business_name: string } | { business_name: string }[] | null;
  sub_services?: { name: string } | null;
  users_profile?: { full_name: string } | { full_name: string }[] | null;
}

interface PriorityListProps {
  tasks: Task[];
  href: string;
  emptyMessage?: string;
  title?: string;
}

function clientName(t: Task): string {
  const c = t.clients;
  if (!c) return '';
  if (Array.isArray(c)) return c[0]?.business_name ?? '';
  return c.business_name ?? '';
}

function assigneeName(t: Task): string {
  const u = t.users_profile;
  if (!u) return '';
  if (Array.isArray(u)) return u[0]?.full_name ?? '';
  return u.full_name ?? '';
}



function urgencyBorder(t: Task): string {
  if (t.due_date) {
    const diff = Math.ceil((new Date(t.due_date).getTime() - Date.now()) / 86_400_000);
    if (diff < 0) return 'border-l-red-500';
    if (diff === 0) return 'border-l-amber-500';
  }
  if (t.status === 'in_progress') return 'border-l-teal-500';
  return 'border-l-transparent';
}

export function PriorityList({ tasks, href, emptyMessage = 'No urgent tasks', title = 'Next due' }: PriorityListProps) {
  const router = useRouter();

  async function handleComplete(e: React.ChangeEvent<HTMLInputElement>, taskId: string) {
    e.preventDefault();
    if (e.target.checked) {
      const r = await transitionTaskAction({ task_id: taskId, to_status: 'completed' });
      if (r.success) {
        toast.success('Task completed');
        router.refresh();
      } else {
        toast.error(r.error);
      }
    }
  }

  return (
    <div className="tff-card h-full flex flex-col">
      <div className="tff-card-head">
        <h3 className="tff-section-title">{title}</h3>
        <Link href={href} className="text-sm text-teal-700 hover:underline font-medium inline-flex items-center gap-1">
          View all <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {tasks.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-10">
          <div className="h-10 w-10 rounded-full bg-slate-50 flex items-center justify-center mb-3 border border-slate-100">
            <Inbox className="h-5 w-5 text-slate-500" />
          </div>
          <p className="text-sm text-slate-600 font-medium">{emptyMessage}</p>
          <p className="text-xs text-slate-500 mt-1">Open tasks due soonest will appear here.</p>
        </div>
      ) : (
        <div>
          {tasks.map((t) => {
            const isCompleted = t.status === 'completed';
            return (
              <div
                key={t.id}
                className={cn(
                  'group tff-row flex items-center gap-3 border-l-[3px] py-2.5 pl-4 pr-5',
                  urgencyBorder(t)
                )}
              >
                <div
                  role="button"
                  tabIndex={0}
                  className="shrink-0"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); } }}
                  aria-label="Toggle task completion"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600 cursor-pointer"
                    checked={isCompleted}
                    onChange={(e) => handleComplete(e, t.id)}
                    disabled={isCompleted}
                  />
                </div>

                <Link href={`${href}/${t.id}`} className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate group-hover:text-teal-700 transition-colors">{displayTaskName(t)}</div>
                  <div className="text-xs text-slate-500">
                    {clientName(t)}
                    {assigneeName(t) ? ` · ${assigneeName(t)}` : ''}
                  </div>
                </Link>

                <div className="hidden shrink-0 items-center gap-2 sm:flex">
                  <span className="text-xs tabular-nums text-slate-500">{dueLabel(t.due_date)}</span>
                  <PriorityPill priority={t.priority ?? 'medium'} />
                </div>

                <div className="flex w-[92px] shrink-0 items-center justify-end">
                  {t.status === 'pending' ? (
                    <Button variant="ghost" size="sm" className="h-7 text-xs text-teal-700 hover:bg-teal-50" onClick={async (e) => { e.preventDefault(); e.stopPropagation(); const r = await transitionTaskAction({ task_id: t.id, to_status: 'in_progress' }); if (r.success) { toast.success('Task started'); router.refresh(); } else toast.error(r.error); }}>
                      <Play className="h-3 w-3 mr-1" /> Start
                    </Button>
                  ) : t.status === 'in_progress' ? (
                    <Button variant="ghost" size="sm" className="h-7 text-xs text-slate-700 hover:bg-slate-50" onClick={async (e) => { e.preventDefault(); e.stopPropagation(); const r = await transitionTaskAction({ task_id: t.id, to_status: 'completed' }); if (r.success) { toast.success('Task completed'); router.refresh(); } else toast.error(r.error); }}>
                      <CheckCircle2 className="h-3 w-3 mr-1" /> Complete
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
