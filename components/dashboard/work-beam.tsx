import { Beam } from '@/components/ui/beam';
import { addDaysIso, type DueSpread } from '@/lib/services/home-metrics';

/** Open tasks by when they are due, each part opening those tasks. */
export function WorkBeam({ due, todayIso, href, title }: { due: DueSpread; todayIso: string; /** The task list, with any person already chosen. */ href: string; title: string }) {
  const to = (from: string | null, until: string | null) => {
    const q = new URLSearchParams(href.split('?')[1] ?? '');
    if (from) q.set('due_from', from);
    if (until) q.set('due_to', until);
    return `${href.split('?')[0]}?${q}`;
  };
  const open = Object.values(due).reduce((s, n) => s + n, 0);
  const day = (n: number) => addDaysIso(todayIso, n);
  return (
    <Beam title={title} hint={`${open} open${due.none > 0 ? `, ${due.none} without a due date` : ''}`}
      late={[
        { key: 'old', label: 'Over a week late', value: due.old, text: String(due.old), colour: '#DC2626', href: to(null, day(-8)) },
        { key: 'late', label: 'Up to a week late', value: due.late, text: String(due.late), colour: '#F59E0B', href: to(day(-7), day(-1)) },
      ]}
      ahead={[
        { key: 'today', label: 'Due today', value: due.today, text: String(due.today), colour: '#0F766E', href: to(todayIso, todayIso) },
        { key: 'week', label: 'Next 7 days', value: due.week, text: String(due.week), colour: '#0D9488', href: to(day(1), day(7)) },
        { key: 'later', label: 'Later', value: due.later, text: String(due.later), colour: '#94A3B8', href: to(day(8), null) },
      ]} />
  );
}
