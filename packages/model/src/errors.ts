export type AdapterErrorKind =
  | 'duplicate_value'
  | 'missing_reference'
  | 'value_required'
  | 'check_failed'
  | 'invalid_value'
  | 'name_taken'
  | 'busy'
  | 'unavailable'
  | 'timeout'
  /** A table or column the definition names is no longer there. */
  | 'outdated'
  /** Two transactions met; the same work may pass when it is run again. */
  | 'collision'
  | 'other';

/** A database failure without driver text, which may repeat record values (ADR 0005). */
export class AdapterError extends Error {
  readonly kind: AdapterErrorKind;

  /** The constraint or column the database named, to turn into field names. */
  readonly constraint: string | undefined;
  readonly column: string | undefined;
  /** The index of the refused record, when several were written together. */
  readonly row: number | undefined;

  constructor(
    kind: AdapterErrorKind,
    message: string,
    where: {
      constraint?: string | undefined;
      column?: string | undefined;
      row?: number | undefined;
    } = {},
  ) {
    super(message);
    this.name = 'AdapterError';
    this.kind = kind;
    this.constraint = where.constraint;
    this.column = where.column;
    this.row = where.row;
  }
}

export type SchemaErrorCode = 'invalid' | 'forbidden' | 'not_found' | 'conflict';

/** A definition change or request that is refused before or instead of running. */
export class SchemaError extends Error {
  readonly code: SchemaErrorCode;
  readonly fields: readonly FieldError[];

  constructor(
    message: string,
    code: SchemaErrorCode = 'invalid',
    fields: readonly FieldError[] = [],
  ) {
    super(message);
    this.name = 'SchemaError';
    this.code = code;
    this.fields = fields;
  }
}

export interface FieldError {
  /** For example `0.items.1.quantity`. */
  readonly path: string;
  readonly message: string;
}

/** A write that is refused. The messages never repeat a value. */
export class ValidationError extends Error {
  readonly fields: readonly FieldError[];

  constructor(fields: readonly FieldError[], message?: string) {
    super(message ?? fields.map((f) => `${f.path}: ${f.message}`).join('; '));
    this.name = 'ValidationError';
    this.fields = fields;
  }
}
