import Link from 'next/link';
import { cn } from '@/lib/utils';

export type ViewTab = {
  key: string;
  label: string;
  count?: number;
  href: string;
  active: boolean;
  tone?: 'danger' | 'warning';
};

/** Saved views as underlined tabs with a count chip. Each tab is a link that sets URL filters. */
export function ViewTabs({ tabs, label = 'Views' }: { tabs: ViewTab[]; label?: string }) {
  return (
    <nav aria-label={label} className="tff-tabs">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.active ? 'true' : undefined}
          className="tff-tab"
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cn('tff-pill', t.count > 0 && t.tone === 'danger' ? 'tff-pill-bad' : t.count > 0 && t.tone === 'warning' ? 'tff-pill-warn' : 'tff-pill-mute')}>
              {t.count.toLocaleString('en-IN')}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
