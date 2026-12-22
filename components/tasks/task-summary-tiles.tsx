import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { Tile } from '@/lib/tasks/tiles';

export type TileView = { tile: Tile; count: number; href: string; active: boolean };

/**
 * Saved views as tabs with a count. Each one is a link that sets the same URL filters the filter bar
 * uses, so the list, the counts and the export always agree. Clicking the active tab clears it.
 */
export function TaskSummaryTiles({ tiles }: { tiles: TileView[] }) {
  return (
    <nav aria-label="Task views" data-testid="task-summary-tiles" className="tff-tabs">
      {tiles.map(({ tile, count, href, active }) => (
        <Link
          key={tile.key}
          href={href}
          aria-current={active ? 'true' : undefined}
          data-testid={`task-tile-${tile.key}`}
          className="tff-tab"
        >
          {tile.label}
          <span className={cn('tff-pill', count > 0 && tile.tone === 'danger' ? 'tff-pill-bad' : count > 0 && tile.tone === 'warning' ? 'tff-pill-warn' : 'tff-pill-mute')}>
            {count.toLocaleString('en-IN')}
          </span>
        </Link>
      ))}
    </nav>
  );
}
