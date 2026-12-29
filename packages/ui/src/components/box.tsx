import { useRender } from '@base-ui/react/use-render';

/** A `div` that can be any element: `render={<main />}` is what `asChild` and slots do elsewhere. */
export function Box({ render, ref, ...props }: useRender.ComponentProps<'div'>) {
  return useRender({ defaultTagName: 'div', render, ref, props });
}
