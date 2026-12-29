import { cn } from 'cn';
import type { ComponentProps } from 'react';
import { Box } from '@web-app/ui/components/box';

/** The width of a page: centred, with side space that grows with the screen. */
export function Container({ className, ...props }: ComponentProps<typeof Box>) {
  return (
    <Box className={cn('mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8', className)} {...props} />
  );
}
