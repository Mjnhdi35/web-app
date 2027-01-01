import { describe, expect, it } from 'vitest';
import { topologicalOrder } from './graph.ts';

function ordered(graph: Readonly<Record<string, readonly string[]>>) {
  return topologicalOrder(Object.keys(graph), (node) => graph[node] ?? []);
}

describe('topologicalOrder', () => {
  it('puts each node after what it needs, and keeps the given order otherwise', () => {
    expect(ordered({ c: ['b'], x: [], b: ['a'], a: [] })).toEqual({ order: ['a', 'b', 'c', 'x'] });
  });

  it('visits what two nodes need once', () => {
    expect(ordered({ top: ['left', 'right'], left: ['low'], right: ['low'] })).toEqual({
      order: ['low', 'left', 'right', 'top'],
    });
  });

  it('gives an empty order for no nodes', () => {
    expect(ordered({})).toEqual({ order: [] });
  });

  it.each([
    ['itself', { a: ['a'] }, ['a', 'a']],
    ['a circle', { a: ['b'], b: ['c'], c: ['a'] }, ['a', 'b', 'c', 'a']],
    ['a circle behind other nodes', { x: ['a'], a: ['b'], b: ['a'] }, ['a', 'b', 'a']],
  ])('names the circle of a node that needs %s', (_, graph, cycle) => {
    expect(ordered(graph)).toEqual({ cycle });
  });
});
