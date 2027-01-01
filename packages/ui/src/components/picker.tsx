'use client';

import { Combobox } from '@base-ui/react/combobox';
import { useRef, useState } from 'react';
import type { Option } from '../lib/form-model.ts';

const sameOption = (a: Option, b: Option) => a.value === b.value;

interface PickerProps {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  /** Several records, or at most one. */
  readonly many: boolean;
  readonly chosen: readonly Option[];
  readonly search: (text: string) => Promise<readonly Option[]>;
  readonly onChange: (chosen: readonly Option[]) => void;
  readonly onBlur: () => void;
  readonly 'aria-invalid': boolean;
  readonly 'aria-describedby': string | undefined;
  readonly 'aria-required': boolean;
}

function Results({ status }: { readonly status: string | undefined }) {
  return (
    <Combobox.Portal>
      <Combobox.Positioner className="z-50 outline-none" sideOffset={4}>
        <Combobox.Popup className="max-h-72 w-[var(--anchor-width)] overflow-y-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md">
          <Combobox.Status className="px-2 text-muted-foreground">{status}</Combobox.Status>
          <Combobox.List>
            {(option: Option) => (
              <Combobox.Item
                key={option.value}
                value={option}
                className="cursor-default rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent data-selected:font-medium"
              >
                {option.label}
              </Combobox.Item>
            )}
          </Combobox.List>
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  );
}

/** Finds records by asking the server, for lists too long to show whole. */
export function Picker({ id, label, many, chosen, search, onChange, ...input }: PickerProps) {
  const [found, setFound] = useState<readonly Option[]>([]);
  const [status, setStatus] = useState<string>();
  const asked = useRef(0);

  const find = async (text: string) => {
    asked.current += 1;
    const turn = asked.current;
    setStatus('Searching');
    let options: readonly Option[] = [];
    let said: string | undefined;
    try {
      options = await search(text.trim());
      if (options.length === 0) said = 'Nothing found';
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      said = error.message;
    }
    // A slow answer to an earlier text must not replace a later one.
    if (turn !== asked.current) return;
    setFound(options);
    setStatus(said);
  };

  const shared = {
    filteredItems: found,
    items: [...found, ...chosen.filter((one) => !found.some((other) => sameOption(one, other)))],
    isItemEqualToValue: sameOption,
    onInputValueChange: (text: string, { reason }: { readonly reason: string }) => {
      // Choosing a record also writes its name into the input.
      if (reason === 'input-change' || reason === 'input-clear') void find(text);
    },
    onOpenChange: (open: boolean, { reason }: { readonly reason: string }) => {
      // Typing opens the list as well, and has asked already.
      if (open && reason !== 'input-change') void find('');
    },
  };
  const inside = (
    <>
      <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-input px-1.5 py-1 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        {many && (
          <Combobox.Chips className="contents" aria-label={`Chosen: ${label}`}>
            {chosen.map((option) => (
              <Combobox.Chip
                key={option.value}
                className="flex items-center gap-1 rounded-md bg-secondary px-1.5 py-0.5 text-sm"
                aria-label={option.label}
              >
                {option.label}
                <Combobox.ChipRemove
                  className="cursor-pointer px-0.5"
                  aria-label={`Remove ${option.label}`}
                >
                  ×
                </Combobox.ChipRemove>
              </Combobox.Chip>
            ))}
          </Combobox.Chips>
        )}
        <Combobox.Input
          {...input}
          id={id}
          placeholder="Type to search"
          className="min-w-32 flex-1 bg-transparent px-1 text-sm outline-none"
        />
        {!many && chosen.length > 0 && (
          <Combobox.Clear className="cursor-pointer px-1 text-sm" aria-label={`Empty ${label}`}>
            ×
          </Combobox.Clear>
        )}
      </div>
      <Results status={status} />
    </>
  );

  return many ? (
    <Combobox.Root multiple {...shared} value={[...chosen]} onValueChange={onChange}>
      {inside}
    </Combobox.Root>
  ) : (
    <Combobox.Root
      {...shared}
      value={chosen[0] ?? null}
      onValueChange={(option) => {
        onChange(option === null ? [] : [option]);
      }}
    >
      {inside}
    </Combobox.Root>
  );
}
