import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ActivityTone } from '@/lib/services/activity-words';

/** One vertical history line, used for tasks, clients and bills. */
export function Timeline({ children }: { children: ReactNode }) {
  return <ol className="tff-timeline">{children}</ol>;
}

export function TimelineRow({ icon: Icon, tone = 'mute', title, detail, meta }: { icon: LucideIcon; tone?: ActivityTone; title: ReactNode; detail?: ReactNode; meta?: ReactNode }) {
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      <span className={`tff-timeline-dot tff-pill-${tone}`}><Icon aria-hidden="true" /></span>
      <div className="min-w-0 flex-1 pt-1">
        <div className="text-[13px] font-medium text-slate-900">{title}</div>
        {detail && <div className="mt-0.5 text-[13px] text-slate-600">{detail}</div>}
        {meta && <div className="mt-0.5 text-xs text-slate-500">{meta}</div>}
      </div>
    </li>
  );
}
