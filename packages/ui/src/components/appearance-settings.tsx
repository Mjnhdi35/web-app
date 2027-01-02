'use client';

import { useId } from 'react';
import { useAppearance } from '../hooks/use-appearance.ts';
import { appearanceKeys, appearanceOptions, type AppearanceKey } from '../lib/appearance.ts';

const names: Record<AppearanceKey, string> = {
  mode: 'Mode',
  accent: 'Colour',
  density: 'Spacing',
  corners: 'Corners',
  text: 'Letters',
};

/** Light or dark, the accent colour, spacing, corners and text size. */
export function AppearanceSettings() {
  const scope = useId();
  const { appearance, change } = useAppearance();
  return (
    <div className="grid gap-4">
      {appearanceKeys.map((key) => (
        <fieldset key={key} className="grid gap-2">
          <legend className="mb-2 font-medium">{names[key]}</legend>
          <div className="flex flex-wrap gap-2">
            {appearanceOptions[key].map((option) => (
              <label
                key={option}
                className="flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 capitalize has-checked:border-primary has-checked:bg-accent has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
              >
                <input
                  type="radio"
                  name={`${scope}${key}`}
                  className="sr-only"
                  checked={appearance[key] === option}
                  onChange={() => {
                    change({ [key]: option });
                  }}
                />
                {key === 'accent' && (
                  <span
                    aria-hidden
                    data-accent={option}
                    className="size-3.5 rounded-full bg-primary"
                  />
                )}
                {option}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
