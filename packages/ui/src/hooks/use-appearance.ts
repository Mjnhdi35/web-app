'use client';

import { useMemo, useSyncExternalStore } from 'react';
import {
  APPEARANCE_STORAGE,
  appearanceKeys,
  readAppearance,
  type Appearance,
} from '../lib/appearance.ts';

const listeners = new Set<() => void>();
// Used when the browser keeps nothing, as in some private windows.
let unsaved: string | null = null;

function stored(): string | null {
  try {
    return window.localStorage.getItem(APPEARANCE_STORAGE) ?? unsaved;
  } catch {
    return unsaved;
  }
}

function show(): void {
  const chosen = readAppearance(stored());
  for (const key of appearanceKeys) document.documentElement.dataset[key] = chosen[key];
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  // Fires in the other tabs of this browser, which then follow.
  if (listeners.size === 0) window.addEventListener('storage', show);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', show);
  };
}

/** The look this browser remembers, and how to change it. */
export function useAppearance() {
  const text = useSyncExternalStore(subscribe, stored, () => null);
  const appearance = useMemo(() => readAppearance(text), [text]);
  const change = (part: Partial<Appearance>) => {
    const next = JSON.stringify({ ...appearance, ...part });
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE, next);
    } catch {
      // It then lasts as long as the page.
      unsaved = next;
    }
    show();
  };
  return { appearance, change };
}
