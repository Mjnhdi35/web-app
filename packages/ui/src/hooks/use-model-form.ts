'use client';

import { useForm, useSelector } from '@tanstack/react-form';
import { useEffect, useId, useState } from 'react';
import {
  readForm,
  type FormField,
  type Problems,
  type Texts,
  type Values,
} from '../lib/form-model.ts';
import { useUnsavedGuard } from './use-unsaved-guard.ts';

export interface ModelFormOptions {
  readonly fields: readonly FormField[];
  /** Set for a change of what exists; without it the form makes something new. */
  readonly initial?: Texts | undefined;
  /** An error it throws is shown; its `fields`, if any, are shown on those inputs. */
  readonly onSubmit: (values: Values) => Promise<void>;
}

function fieldProblems(error: Error): Problems {
  const fields: unknown = 'fields' in error ? error.fields : undefined;
  if (!Array.isArray(fields)) return {};
  return Object.fromEntries(
    fields.flatMap((problem: unknown) =>
      typeof problem === 'object' &&
      problem !== null &&
      'path' in problem &&
      'message' in problem &&
      typeof problem.path === 'string' &&
      typeof problem.message === 'string'
        ? // The API numbers the records of a write: `0.title`.
          [[problem.path.replace(/^\d+\./, ''), problem.message]]
        : [],
    ),
  );
}

export function useModelForm({ fields, initial, onSubmit }: ModelFormOptions) {
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState<string>();
  // A page that was left may stay in the document, hidden, so ids must differ between forms.
  const scope = useId();
  const defaultValues: Texts = Object.fromEntries(
    fields.map(({ name, start = '' }) => [
      name,
      initial === undefined ? start : (initial[name] ?? ''),
    ]),
  );

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value, formApi }) => {
      setFailure(undefined);
      const read = readForm(fields, value, initial);
      setProblems(read.ok ? {} : read.problems);
      if (!read.ok) return;
      try {
        await onSubmit(read.values);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        setProblems(fieldProblems(error));
        setFailure(error.message);
        return;
      }
      if (initial === undefined) formApi.reset();
    },
  });

  // While it is being sent the page may move on by itself.
  useUnsavedGuard(useSelector(form.store, (state) => !state.isDefaultValue && !state.isSubmitting));

  // Hiding a page runs this cleanup, so a form is empty when it is opened again.
  useEffect(
    () => () => {
      form.reset();
      setProblems({});
      setFailure(undefined);
    },
    [form],
  );

  const change = (name: string, value: string) => {
    const before = form.getFieldValue(name);
    form.setFieldValue(name, value);
    for (const { name: other, follows } of fields) {
      if (follows?.field !== name || form.getFieldValue(other) !== follows.make(before)) continue;
      form.setFieldValue(other, follows.make(value));
    }
  };

  return { form, problems, failure, scope, change };
}
