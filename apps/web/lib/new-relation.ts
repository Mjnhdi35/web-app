/** A relation in the words of people, and the change that makes it. */
import type { Relation, Table } from '@web-app/sdk';
import type { FormField, Values } from '@web-app/ui/lib/form-model';
import { suggestName } from '@web-app/validation';

/** Seen from the table whose screen is open: it has one of the other, or many, or both do. */
export const shapes = ['one', 'many', 'both'] as const;
export type Shape = (typeof shapes)[number];

export const called = (table: Table) => table.label ?? table.name;

export function sentence(shape: Shape, table: Table, other: Table): string {
  const [here, there] = [called(table), called(other)];
  switch (shape) {
    case 'one':
      return `Each ${here} has one ${there}`;
    case 'many':
      return `Each ${here} has many ${there}, each ${there} has one ${here}`;
    case 'both':
      return `Each ${here} has many ${there}, each ${there} has many ${here}`;
  }
}

/** The name, or the first like it that neither a field nor a relation of the table has. */
function freeIn(table: Table, wanted: string): string {
  const taken = new Set([...table.columns, ...table.relations].map(({ name }) => name));
  const base = wanted.slice(0, 57);
  const isFree = (name: string) => !taken.has(name) && !taken.has(`${name}_id`);
  let name = base;
  for (let number = 2; !isFree(name); number += 1) name = `${base}_${String(number)}`;
  return name;
}

export function relationFields(shape: Shape, table: Table, other: Table): FormField[] {
  const [holder, owner] = shape === 'one' ? [table, other] : [other, table];
  const nameHere = (text: string) => {
    const name = suggestName(text);
    return name === '' ? '' : freeIn(table, name);
  };
  const back = other.name === table.name ? `other_${table.name}` : table.name;
  const deletion: readonly FormField[] = [
    {
      name: 'onDelete',
      label: `When a ${called(owner)} is deleted`,
      control: 'select',
      required: true,
      start: 'restrict',
      options: [
        { value: 'restrict', label: `Refuse while a ${called(holder)} still has it` },
        { value: 'set_null', label: `Keep each ${called(holder)}, without it` },
        { value: 'cascade', label: `Delete each ${called(holder)} that has it as well` },
      ],
    },
    { name: 'required', label: `Every ${called(holder)} must have one`, control: 'checkbox' },
  ];
  return [
    {
      name: 'label',
      label: `What is it called in ${called(table)}?`,
      control: 'text',
      required: true,
      start: called(other),
    },
    ...(shape === 'both' ? [] : deletion),
    {
      name: 'name',
      label: 'Technical name',
      control: 'text',
      required: true,
      more: true,
      start: nameHere(called(other)) || freeIn(table, other.name),
      follows: { field: 'label', make: nameHere },
    },
    {
      name: 'otherName',
      label: `Technical name in ${called(other)}`,
      control: 'text',
      required: true,
      more: true,
      start: freeIn(other, back),
    },
  ];
}

export function relationChange(shape: Shape, table: Table, other: Table, values: Values): object {
  const { label, name, otherName, onDelete, required } = values;
  const rule = { onDelete, is_nullable: required !== true };
  const here = { table: table.name, name, target: other.name, reverseName: otherName };
  switch (shape) {
    case 'one':
      return { kind: 'add_reference', ...here, label, ...rule };
    case 'many':
      return {
        kind: 'add_reference',
        table: other.name,
        name: otherName,
        target: table.name,
        reverseName: name,
        label: called(table),
        ...rule,
      };
    case 'both':
      return { kind: 'link_tables', ...here, label: `${called(table)} – ${String(label)}` };
  }
}

/** The input a refusal is about; the names change places when the other table holds the field. */
export function relationInput(shape: Shape, path: string): string {
  const input = path.split('.').at(-1);
  if (input !== 'name' && input !== 'reverseName') return input ?? '';
  return (input === 'name') === (shape !== 'many') ? 'name' : 'otherName';
}

/** What takes a relation away; the table in between goes with its links. */
export function removal(table: string, relation: Relation): object {
  switch (relation.kind) {
    case 'many_to_one':
      return { kind: 'delete_column', table, column: relation.column, withRules: true };
    case 'one_to_many':
      return {
        kind: 'delete_column',
        table: relation.target,
        column: relation.targetColumn,
        withRules: true,
      };
    case 'many_to_many':
      return { kind: 'delete_table', table: relation.through };
  }
}
