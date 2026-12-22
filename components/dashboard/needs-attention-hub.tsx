'use client';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Pill } from '@/components/ui/pill';
import { ServiceTile } from '@/components/ui/service-tile';
import EmptyState from '@/components/sophistication/empty-state';

export type AttentionItem = {
  id: string;
  type: 'blocked' | 'approval';
  title: string;
  client: string;
  reason: string;
  color: 'amber' | 'red' | 'blue' | 'teal' | 'orange';
  href: string;
  amount?: number;
  amountLabel?: string;
};

export function NeedsAttentionHub({ items = [] }: { items?: AttentionItem[] }) {
  return (
    <div className="tff-card h-full flex flex-col">
      <div className="tff-card-head">
        <h3 className="tff-section-title">Needs attention</h3>
        <span className="text-xs text-slate-500">Overdue and stuck across the firm</span>
      </div>

      {items.length === 0 ? (
        <EmptyState title="All clear" body="No items need your immediate attention right now." variant="all-clear" />
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                className="group tff-row flex items-center gap-3 px-5 py-2.5"
              >
                <ServiceTile name={item.title} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{item.title}</div>
                  <div className="text-xs text-slate-500 truncate">{item.client}</div>
                </div>
                <Pill tone={item.reason === 'Stuck' ? 'info' : item.color === 'red' ? 'bad' : 'warn'}>{item.reason}{item.amountLabel ? ` · ${item.amountLabel}` : ''}</Pill>
                <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-slate-500 shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
