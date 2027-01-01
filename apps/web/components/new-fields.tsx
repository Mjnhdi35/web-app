'use client';

import { ApiError, type Table } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { ModelForm } from '@web-app/ui/components/model-form';
import { Problem, Section } from '@web-app/ui/components/page';
import { useUnsavedGuard } from '@web-app/ui/hooks/use-unsaved-guard';
import type { Problems, Values } from '@web-app/ui/lib/form-model';
import { useId, useState } from 'react';
import type { usePlan } from '../hooks/use-plan';
import {
  allKinds,
  columnOf,
  commonKinds,
  inputOf,
  kindFields,
  kindNames,
  textsOf,
  type Kind,
} from '../lib/new-field';

interface Waiting {
  readonly key: number;
  readonly kind: Kind;
  readonly column: Values;
  readonly problems?: Problems;
}

function KindChoice({
  kind,
  onChoose,
}: {
  readonly kind: Kind;
  readonly onChoose: (kind: Kind) => void;
}) {
  const scope = useId();
  const [all, setAll] = useState(false);
  return (
    <fieldset className="flex flex-wrap gap-2 text-sm">
      <legend className="mb-2 font-medium">What does it hold?</legend>
      {(all || !commonKinds.includes(kind) ? allKinds : commonKinds).map((each) => (
        <label
          key={each}
          className="cursor-pointer rounded-lg border px-2.5 py-1.5 has-checked:border-primary has-checked:bg-accent has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
        >
          <input
            type="radio"
            name={scope}
            className="sr-only"
            checked={each === kind}
            onChange={() => {
              onChoose(each);
            }}
          />
          {kindNames[each]}
        </label>
      ))}
      {!all && commonKinds.includes(kind) && (
        <Button
          variant="ghost"
          onClick={() => {
            setAll(true);
          }}
        >
          All kinds
        </Button>
      )}
    </fieldset>
  );
}

function WaitingList({
  fields,
  onRemove,
  onChange,
}: {
  readonly fields: readonly Waiting[];
  readonly onRemove: (key: number) => void;
  readonly onChange: (field: Waiting) => void;
}) {
  return (
    <ul aria-label="Not saved yet" className="divide-y rounded-lg border text-sm">
      {fields.map((field) => {
        const { key, kind, column, problems = {} } = field;
        return (
          <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
            <span className="font-medium">{String(column['label'])}</span>
            <span className="text-muted-foreground">{kindNames[kind]}</span>
            <Button
              variant="ghost"
              className="ml-auto"
              aria-label={`Change ${String(column['label'])}`}
              onClick={() => {
                onChange(field);
              }}
            >
              Change
            </Button>
            <Button
              variant="ghost"
              aria-label={`Remove ${String(column['label'])}`}
              onClick={() => {
                onRemove(key);
              }}
            >
              Remove
            </Button>
            {Object.values(problems).map((message) => (
              <p key={message} className="w-full text-destructive">
                {message}
              </p>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

/** The changes that make the fields, and the one that says which names the records. */
function changesFor(table: Table, waiting: readonly Waiting[]): object[] {
  const changes = waiting.map(({ column }) => ({
    kind: 'add_column',
    table: table.name,
    column,
  }));
  const naming = waiting.find(({ kind }) => kind === 'short_text')?.column['name'];
  if (table.displayColumn !== undefined || naming === undefined) return changes;
  return [...changes, { kind: 'describe', table: table.name, displayColumn: naming }];
}

/** Fields wait in a list and are saved together: all of them, or none. */
export function NewFields({
  table,
  plan,
}: {
  readonly table: Table;
  readonly plan: ReturnType<typeof usePlan>;
}) {
  const [kind, setKind] = useState<Kind>('short_text');
  const [waiting, setWaiting] = useState<readonly Waiting[]>([]);
  const [made, setMade] = useState(0);
  /** Taken out of the list to be changed. */
  const [taken, setTaken] = useState<Waiting>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  useUnsavedGuard(waiting.length > 0 && !busy);

  const typed = taken === undefined ? {} : textsOf(taken.column);
  const save = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      await plan.save(changesFor(table, waiting));
      setWaiting([]);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      const refused = error instanceof ApiError ? error.fields : [];
      const problems = waiting.map((_, index) =>
        Object.fromEntries(
          refused.flatMap(({ path, message }) => {
            const [at, , ...input] = path.split('.');
            return at === String(index) ? [[inputOf(input.join('.')), message]] : [];
          }),
        ),
      );
      setWaiting(waiting.map((one, index) => ({ ...one, problems: problems[index] ?? {} })));
      setFailure(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="New fields">
      {waiting.length > 0 && (
        <>
          <WaitingList
            fields={waiting}
            onChange={(field) => {
              setWaiting(waiting.filter((one) => one !== field));
              setKind(field.kind);
              setTaken(field);
            }}
            onRemove={(key) => {
              setWaiting(waiting.filter((one) => one.key !== key));
            }}
          />
          {failure !== undefined && <Problem>{failure}</Problem>}
          <Button className="justify-self-start" disabled={busy} onClick={() => void save()}>
            {waiting.length === 1 ? 'Save 1 field' : `Save ${String(waiting.length)} fields`}
          </Button>
        </>
      )}
      <KindChoice
        kind={kind}
        onChoose={(next) => {
          setKind(next);
          setTaken(undefined);
        }}
      />
      {Object.values(taken?.problems ?? {}).map((message) => (
        <Problem key={message}>{message}</Problem>
      ))}
      <ModelForm
        // Another kind asks other things.
        key={`${kind} ${String(made)}-${String(taken?.key)}`}
        title="New field"
        submitLabel="Add to the list"
        fields={kindFields(kind).map((field) => ({
          ...field,
          start: typed[field.name] ?? field.start ?? '',
        }))}
        onSubmit={(values) => {
          setWaiting([...waiting, { key: made, kind, column: columnOf(kind, values) }]);
          setMade(made + 1);
          setTaken(undefined);
          return Promise.resolve();
        }}
      />
    </Section>
  );
}
