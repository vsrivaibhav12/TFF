'use client';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

/** Text cut short by its column; a click shows all of it. */
export function FullText({ text, mono }: { text: string | null | undefined; mono?: boolean }) {
  if (!text) return <span className="text-slate-300">—</span>;
  const face = mono ? 'font-mono text-xs' : 'text-[13px]';
  return (
    <Popover>
      <PopoverTrigger asChild><button type="button" className={`block max-w-full truncate text-left text-slate-600 hover:text-slate-900 ${face}`}>{text}</button></PopoverTrigger>
      <PopoverContent align="start" className={`max-h-80 w-96 max-w-[90vw] overflow-auto whitespace-pre-wrap break-words p-3 text-slate-700 ${face}`}>{text}</PopoverContent>
    </Popover>
  );
}
