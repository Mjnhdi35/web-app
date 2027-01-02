/** What the steps of a plan write with: the transaction, and the system tables. */
import { SchemaError, type TableDefinition } from '@web-app/model';
import type { SchemaReader, SchemaWriter } from '@web-app/database';
import {
  CHANGE_STEPS,
  CHANGES,
  CHECKS,
  FIELDS,
  INDEX_FIELDS,
  INDEXES,
  LINKS,
  RELATIONS,
  TABLES,
} from '@web-app/metadata';

export type SystemTables = (name: string) => TableDefinition;

export interface Site {
  readonly writer: SchemaWriter;
  readonly system: SystemTables;
}

/** The definitions of the system tables the changes write to. */
export async function systemTables(reader: SchemaReader): Promise<SystemTables> {
  const loaded = new Map<string, TableDefinition>();
  for (const name of [
    TABLES,
    FIELDS,
    RELATIONS,
    LINKS,
    INDEXES,
    INDEX_FIELDS,
    CHECKS,
    CHANGES,
    CHANGE_STEPS,
  ]) {
    const definition = await reader.loadTable(name);
    if (definition !== undefined) loaded.set(name, definition);
  }
  return (name) => {
    const definition = loaded.get(name);
    if (definition === undefined) throw new SchemaError(`${name} is missing; migrate first`);
    return definition;
  };
}
