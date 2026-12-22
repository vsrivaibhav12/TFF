'use client';

import Link from 'next/link';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { Pill } from '@/components/ui/pill';
import { PriorityPill } from '@/components/tasks/task-cells';
import { cn, formatDateIST, displayTaskName } from '@/lib/utils';
import { Calendar, Briefcase, Bell, MessageSquare } from 'lucide-react';
import { TaskLabelPills, type TaskLabel } from './task-label-pills';
import { ProgressRing } from '@/components/ui/progress-ring';

interface TaskCardProps {
  task: {
    id: string;
    title: string;
    status: string;
    priority?: string | null;
    due_date?: string | null;
    period_year?: number | null;
    period_month?: number | null;
    period_quarter?: number | null;
    clients?: { business_name: string } | { business_name: string }[] | null;
    sub_services?: { name: string } | null;
    is_blocked_on_client?: boolean;
    is_stuck?: boolean;
    assignee?: { full_name?: string | null } | null;
    work_item_type?: string;
    work_item_label?: string;
    progress_pct?: number;
    labels?: TaskLabel[];
  };
  hrefPrefix?: string;
}

const typeBorderColours: Record<string, string> = {
  task: 'border-l-blue-500',
  notice: 'border-l-rose-500',
  query: 'border-l-purple-500',
};

const typeIcons: Record<string, React.ReactNode> = {
  task: <Briefcase className="h-3 w-3" />,
  notice: <Bell className="h-3 w-3" />,
  query: <MessageSquare className="h-3 w-3" />,
};

function isOverdue(dueDate?: string | null): boolean {
  if (!dueDate) return false;
  return new Date(dueDate) < new Date(new Date().toDateString());
}

function clientName(task: TaskCardProps['task']): string {
  const c = task.clients;
  if (!c) return '';
  if (Array.isArray(c)) return c[0]?.business_name ?? '';
  return c.business_name ?? '';
}

export function TaskCard({ task, hrefPrefix }: TaskCardProps) {
  const overdue = isOverdue(task.due_date);
  const workType = task.work_item_type ?? 'task';
  const progress = task.progress_pct ?? 0;

  return (
    <Link
      href={`${hrefPrefix}/${task.id}`}
      className={cn(
        'tff-card tff-row group block border-l-4 p-4',
        typeBorderColours[workType] || typeBorderColours.task
      )}
    >
      {/* Top row: type + priority */}
      <div className="flex items-center justify-between gap-2">
        <Pill tone="info" icon={false}>{typeIcons[workType] || typeIcons.task} {task.work_item_label ?? 'Task'}</Pill>
        <PriorityPill priority={task.priority ?? 'medium'} />
      </div>

      {/* Sub Service + Client */}
      <div className="mt-2.5">
        <span className="font-medium text-sm text-slate-900 line-clamp-2 leading-snug group-hover:text-teal-700 transition-colors">
          {displayTaskName(task)}
        </span>
        {clientName(task) && (
          <p className="text-xs text-slate-500 mt-1 truncate">{clientName(task)}</p>
        )}
        {task.labels && task.labels.length > 0 && (
          <div className="mt-1.5">
            <TaskLabelPills labels={task.labels} maxVisible={3} size="xs" />
          </div>
        )}
      </div>

      {/* Bottom row: due date + progress ring */}
      <div className="flex items-center justify-between mt-3">
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <Calendar className="h-3 w-3" />
          <span className={cn(overdue && 'text-red-500 font-medium')}>{task.due_date ? formatDateIST(task.due_date) : 'No due date'}</span>
        </div>
        {task.assignee?.full_name && (
          <InitialsAvatar name={task.assignee.full_name} size="sm" />
        )}
      </div>

      {/* Progress ring */}
      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
        <span className="text-xs text-slate-500 font-medium">{progress}% complete</span>
        <ProgressRing progress={progress} size={28} strokeWidth={3} hideLabel gradient />
      </div>

      {(task.is_blocked_on_client || task.is_stuck) && (
        <div className="mt-2"><Pill tone="warn">{task.is_blocked_on_client ? 'Awaiting client' : 'Stuck'}</Pill></div>
      )}
    </Link>
  );
}
