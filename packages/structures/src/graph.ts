/** Either every node in order, or a circle that makes an order impossible. */
export type Ordering<T> =
  | { readonly order: T[]; readonly cycle?: never }
  /** Each node needs the next; the first is repeated at the end. */
  | { readonly order?: never; readonly cycle: T[] };

/**
 * Every node after all that it needs, and otherwise in the order given, so the same input always
 * gives the same order. Nodes that are only needed are included.
 */
export function topologicalOrder<T>(
  nodes: Iterable<T>,
  needs: (node: T) => Iterable<T>,
): Ordering<T> {
  const done = new Set<T>();
  // The nodes being visited, in order, each needed by the one before.
  const path = new Set<T>();

  const visit = (node: T): T[] | undefined => {
    if (done.has(node)) return undefined;
    if (path.has(node)) {
      const trail = [...path];
      return [...trail.slice(trail.indexOf(node)), node];
    }
    path.add(node);
    for (const needed of needs(node)) {
      const cycle = visit(needed);
      if (cycle !== undefined) return cycle;
    }
    path.delete(node);
    done.add(node);
    return undefined;
  };

  for (const node of nodes) {
    const cycle = visit(node);
    if (cycle !== undefined) return { cycle };
  }
  return { order: [...done] };
}
