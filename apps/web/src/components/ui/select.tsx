import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * Styled native `<select>`. Used for the short fixed lists in this app (role, status): it works with
 * keyboards, screen readers and touch out of the box.
 */
function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  );
}

export { Select };
