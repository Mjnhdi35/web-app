import type { ComponentProps } from 'react';

/** The browser's own list, styled like the inputs. */
export function Select(props: ComponentProps<'select'>) {
  return (
    <select
      className="h-8 min-w-0 rounded-lg border border-input bg-background px-2 text-sm"
      {...props}
    />
  );
}
