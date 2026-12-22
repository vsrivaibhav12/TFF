'use client';

import { type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface QuickAction {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  variant?: 'default' | 'secondary';
}

interface QuickActionBarProps {
  actions: QuickAction[];
  className?: string;
  /** On the dark Home banner. */
  onDark?: boolean;
}

export function QuickActionBar({ actions, className, onDark }: QuickActionBarProps) {
  return (
    <div className={cn('flex items-center gap-2 flex-wrap', className)}>
      {actions.map((action) => {
        const Icon = action.icon;
        const isDefault = action.variant === 'default' || !action.variant;
        return (
          <button
            key={action.label}
            onClick={action.onClick}
            className={cn(
              'flex items-center gap-2 h-9 px-3.5 rounded-[10px] text-sm font-medium transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2',
              onDark
                ? isDefault ? 'bg-white text-[#0B6B62] shadow-[0_6px_16px_-6px_rgba(0,0,0,0.4)] hover:bg-[#F1FBF9]' : 'bg-white/10 text-white ring-1 ring-inset ring-white/20 hover:bg-white/20'
                : isDefault
                ? 'bg-gradient-to-b from-[#14A89B] to-[#0D8A7F] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_0_0_1px_#0B7C72] hover:to-[#0F766E]'
                : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 hover:border-slate-300'
            )}
          >
            <Icon className={cn('h-4 w-4', onDark ? '' : isDefault ? 'text-white' : 'text-slate-500')} />
            {action.label}
          </button>
        );
      })}
    </div>
  );
}
