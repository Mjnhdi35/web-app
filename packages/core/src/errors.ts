export type AdapterErrorKind =
  | 'duplicate_value'
  | 'missing_reference'
  | 'value_required'
  | 'check_failed'
  | 'invalid_value'
  | 'name_taken'
  | 'busy'
  | 'unavailable'
  | 'other';

/** A database failure without driver text, which may repeat record values (ADR 0005). */
export class AdapterError extends Error {
  readonly kind: AdapterErrorKind;

  constructor(kind: AdapterErrorKind, message: string) {
    super(message);
    this.name = 'AdapterError';
    this.kind = kind;
  }
}

/** A definition change that is refused before or instead of running. */
export class SchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaError';
  }
}
