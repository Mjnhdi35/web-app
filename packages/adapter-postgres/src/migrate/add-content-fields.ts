import { FIELD_OPTIONS, FIELDS } from '@web-app/core';
import type { Knex } from 'knex';
import { widenCheck } from './widen-check.ts';

/** A field may be a `time`, and have a format, choices, a label, a widget or `auto` (ADR 0021). */
export async function addContentFields(db: Knex): Promise<void> {
  // Written out: a later type or option needs its own migration.
  const types = [
    'integer',
    'bigint',
    'decimal',
    'float',
    'string',
    'text',
    'boolean',
    'date',
    'datetime',
    'time',
    'uuid',
    'json',
  ];
  await widenCheck(db, FIELDS, 'type', types);
  const sizes = ['length', 'precision', 'scale', 'default', 'min', 'max'];
  const content = ['format', 'choices', 'label', 'widget', 'auto'];
  await widenCheck(db, FIELD_OPTIONS, 'key', [...sizes, ...content]);
}
