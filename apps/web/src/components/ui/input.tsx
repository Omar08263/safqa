import { InputHTMLAttributes, forwardRef } from 'react';
import { cn } from '../../lib/utils';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'ds-field w-full px-4 text-sm outline-none placeholder:text-muted',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
