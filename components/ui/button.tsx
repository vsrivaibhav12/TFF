import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] text-sm font-medium ring-offset-background transition-[background-color,border-color,box-shadow,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]',
  {
    variants: {
      variant: {
        default:
          'bg-gradient-to-b from-[#14A89B] to-[#0D8A7F] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_0_0_1px_#0B7C72,0_6px_14px_-4px_rgba(13,148,136,0.5)] hover:from-[#12A093] hover:to-[#0F766E]',
        destructive: 'bg-red-600 text-white hover:bg-red-700',
        outline:
          'border border-[#DCDFE5] bg-white text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:border-slate-400 hover:shadow-[0_2px_5px_rgba(15,23,42,0.08)]',
        secondary: 'bg-slate-100 text-slate-900 hover:bg-slate-200',
        ghost: 'hover:bg-slate-100 hover:text-slate-900',
        link: 'text-teal-700 underline-offset-4 hover:underline',
        teal: 'bg-teal-50 text-teal-700 border border-teal-200 hover:bg-teal-100 hover:border-teal-300',
      },
      size: {
        default: 'h-10 md:h-9 px-4 py-2',
        sm: 'h-9 md:h-8 px-3 text-sm',
        lg: 'h-11 px-6 text-base',
        icon: 'h-10 w-10 md:h-9 md:w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
