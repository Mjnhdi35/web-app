'use client';

import { Dialog as Primitive } from '@base-ui/react/dialog';
import { cn } from 'cn';
import type { ComponentProps } from 'react';

export const Dialog = Primitive.Root;

/** The window over the page, with what lies behind it dimmed and out of reach. */
export function DialogContent({
  className,
  ...props
}: Omit<ComponentProps<typeof Primitive.Popup>, 'className'> & { readonly className?: string }) {
  return (
    <Primitive.Portal>
      <Primitive.Backdrop className="fixed inset-0 z-50 bg-black/40" />
      <Primitive.Popup
        className={cn(
          'fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none',
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}

export function DialogTitle(props: Omit<ComponentProps<typeof Primitive.Title>, 'className'>) {
  return <Primitive.Title className="text-base font-medium" {...props} />;
}

export function DialogDescription(
  props: Omit<ComponentProps<typeof Primitive.Description>, 'className'>,
) {
  return <Primitive.Description className="text-muted-foreground" {...props} />;
}
