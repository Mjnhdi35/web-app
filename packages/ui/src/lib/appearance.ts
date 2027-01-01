/** What a person may choose about the look. The first of each is what applies unasked. */
export const appearanceOptions = {
  mode: ['system', 'light', 'dark'],
  accent: ['neutral', 'blue', 'green', 'violet', 'rose', 'amber'],
  density: ['normal', 'compact', 'roomy'],
  corners: ['normal', 'square', 'round'],
  text: ['normal', 'small', 'large'],
} as const;

export type AppearanceKey = keyof typeof appearanceOptions;
export type Appearance = Readonly<Record<AppearanceKey, string>>;

export const APPEARANCE_STORAGE = 'appearance';
export const appearanceKeys = ['mode', 'accent', 'density', 'corners', 'text'] as const;

/** The stored choice; whatever is missing or unknown falls back to the first option. */
export function readAppearance(stored: string | null): Appearance {
  let given: unknown;
  try {
    given = JSON.parse(stored ?? '{}');
  } catch {
    given = undefined;
  }
  const known = new Map(
    typeof given === 'object' && given !== null ? Object.entries(given) : undefined,
  );
  const choice = (key: AppearanceKey): string =>
    appearanceOptions[key].find((option) => option === known.get(key)) ?? appearanceOptions[key][0];
  return {
    mode: choice('mode'),
    accent: choice('accent'),
    density: choice('density'),
    corners: choice('corners'),
    text: choice('text'),
  };
}

/**
 * Marks the document before the first paint, so a reload does not flash. It runs as text in the
 * page, before any module has loaded; values the style sheet does not know change nothing.
 */
export const appearanceScript = `(() => {
  const marks = document.documentElement.dataset;
  marks.mode = 'system';
  try {
    const stored = JSON.parse(localStorage.getItem('${APPEARANCE_STORAGE}')) ?? {};
    for (const key of ${JSON.stringify(appearanceKeys)}) if (stored[key]) marks[key] = stored[key];
  } catch {}
})()`;
