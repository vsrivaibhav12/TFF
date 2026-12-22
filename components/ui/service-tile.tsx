import { cn } from '@/lib/utils';
import { serviceFamily, serviceLabel, type ServiceFamily } from '@/lib/services/service-family';

const FAMILY: Record<ServiceFamily, string> = {
  gst: 'bg-[#E6F6F3] text-[#0B6B62] ring-[#0D9488]/15',
  income_tax: 'bg-[#EEF0FF] text-[#4F46E5] ring-[#4F46E5]/15',
  roc: 'bg-[#FDF3DC] text-[#A16207] ring-[#A16207]/15',
  other: 'bg-[#F1F3F6] text-[#475569] ring-[#475569]/10',
};

/** The square that says what kind of work a row is: GST teal, income tax indigo, ROC amber, the rest slate. */
export function ServiceTile({ name, size = 'md', className }: { name: string | null | undefined; size?: 'sm' | 'md'; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center justify-center font-semibold ring-1 ring-inset', size === 'sm' ? 'h-7 w-7 rounded-lg text-[10px]' : 'h-9 w-9 rounded-[10px] text-[11px]', FAMILY[serviceFamily(name)], className)}>
      {serviceLabel(name)}
    </span>
  );
}
