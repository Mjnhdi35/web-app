import {
  autoValues,
  columnTypes,
  formats,
  idTypes,
  onDeleteActions,
  valueSchema,
  widgets,
  type Auto,
  type ColumnType,
  type Format,
  type Meaning,
  type Widget,
} from '@web-app/validation';
import type { Filter } from './filter.ts';

export { autoValues, columnTypes, formats, idTypes, valueSchema, widgets };
export type { Auto, ColumnType, Format, Widget };

export type Row = Readonly<Record<string, unknown>>;

export interface ColumnModel {
  readonly name: string;
  readonly type: ColumnType;
  readonly length: number | null;
  readonly precision: number | null;
  readonly scale: number | null;
  readonly is_nullable: boolean;
  /** The value of a record that names none; null when there is no default. */
  readonly default: unknown;
  /** The id of the record, which never changes. The database makes it when it is a number. */
  readonly identity: boolean;
  /** Never returned, filtered or sorted on. */
  readonly is_hidden?: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly format?: Format;
  /** The only texts the column takes. */
  readonly choices?: readonly string[];
  /** The name people see. */
  readonly label?: string;
  /** How a form asks for the text. */
  readonly widget?: Widget;
  readonly auto?: Auto;
  /** What it is to people (ADR 0029). */
  readonly meaning?: Meaning;
  /** Made by a migration, so it changes only through one. */
  readonly is_system?: boolean;
  readonly description?: string;
  /** The values of the columns a developer added to `sys_fields`. */
  readonly extra?: Row;
}

export type IdType = (typeof idTypes)[number];

export type OnDelete = (typeof onDeleteActions)[number];

export type ConstraintModel =
  | {
      readonly kind: 'primary_key' | 'unique';
      readonly name: string;
      readonly columns: readonly string[];
    }
  | {
      readonly kind: 'foreign_key';
      readonly name: string;
      readonly columns: readonly string[];
      readonly references: { readonly table: string; readonly columns: readonly string[] };
      readonly onDelete: OnDelete;
    }
  | { readonly kind: 'check'; readonly name: string; readonly condition: Filter };

export interface IndexModel {
  readonly name: string;
  readonly is_unique: boolean;
  readonly columns: readonly { readonly name: string; readonly descending: boolean }[];
}

/** A way from a record to other records, built on foreign keys. */
export type RelationModel =
  | {
      readonly kind: 'many_to_one';
      readonly name: string;
      readonly target: string;
      /** The column of this table that holds the id of the target. */
      readonly column: string;
    }
  | {
      readonly kind: 'one_to_many';
      readonly name: string;
      readonly target: string;
      /** The column of the target that holds the id of this record. */
      readonly targetColumn: string;
    }
  | {
      readonly kind: 'many_to_many';
      readonly name: string;
      readonly target: string;
      /** The junction table, its column for this record and its column for the target. */
      readonly through: string;
      readonly column: string;
      readonly targetColumn: string;
    };

export interface TableDefinition {
  readonly name: string;
  readonly columns: readonly ColumnModel[];
  readonly constraints: readonly ConstraintModel[];
  readonly indexes: readonly IndexModel[];
  readonly relations: readonly RelationModel[];
  /** The values of the columns a developer added to `sys_tables`. */
  readonly extra?: Row;
}

export interface TableModel extends TableDefinition {
  readonly rows: readonly Row[];
}

/** The id column, which has no record of its own: the table says its type (ADR 0030). */
export function idColumn(type: IdType): ColumnModel {
  return {
    name: 'id',
    type,
    length: null,
    precision: null,
    scale: null,
    is_nullable: false,
    default: null,
    identity: true,
  };
}
