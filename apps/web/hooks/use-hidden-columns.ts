'use client';

import { check, z } from '@web-app/validation';
import { useMemo, useSyncExternalStore } from 'react';

const names = z.array(z.string());
const keyOf = (table: string) => `columns:${table}`;
const CHANGED = 'columns-changed';

function subscribe(notify: () => void) {
  // `storage` tells only the other tabs.
  window.addEventListener('storage', notify);
  window.addEventListener(CHANGED, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(CHANGED, notify);
  };
}

function listed(text: string | null): readonly string[] {
  if (text === null) return [];
  try {
    const found = check(names, JSON.parse(text));
    return found.ok ? found.value : [];
  } catch (error) {
    // Written by something else: every column is shown again.
    if (error instanceof SyntaxError) return [];
    throw error;
  }
}

/** The columns a person has hidden in the list of one table, kept in this browser. */
export function useHiddenColumns(table: string) {
  const text = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(keyOf(table)),
    () => null,
  );
  const hidden = useMemo(() => listed(text), [text]);
  const toggle = (column: string) => {
    const next = hidden.includes(column)
      ? hidden.filter((name) => name !== column)
      : [...hidden, column];
    localStorage.setItem(keyOf(table), JSON.stringify(next));
    window.dispatchEvent(new Event(CHANGED));
  };
  return { hidden, toggle };
}
