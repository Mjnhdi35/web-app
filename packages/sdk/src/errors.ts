export interface FieldProblem {
  /** For example `0.items.1.quantity`. */
  readonly path: string;
  readonly message: string;
}

/** A call that did not succeed. `status` is 0 when the API gave no answer. */
export class ApiError extends Error {
  readonly status: number;
  readonly fields: readonly FieldProblem[];

  constructor(
    status: number,
    message: string,
    options: { fields?: readonly FieldProblem[]; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'ApiError';
    this.status = status;
    this.fields = options.fields ?? [];
  }
}
