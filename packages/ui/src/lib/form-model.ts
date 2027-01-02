/**
 * One description of a form, whatever it comes from: a table of the database
 * (by the web app) or a list written in the frontend.
 */

export type Control =
  | 'text'
  | 'email'
  | 'url'
  | 'tel'
  | 'password'
  | 'number'
  | 'textarea'
  | 'date'
  | 'datetime'
  | 'time'
  | 'boolean'
  | 'checkbox'
  | 'select'
  | 'picker';

export interface Option {
  readonly value: string;
  readonly label: string;
}

export type Read =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string };

export interface FormField {
  readonly name: string;
  /** The name is shown when there is none. */
  readonly label?: string;
  readonly control: Control;
  /** What can be chosen; of a picker, what is known without a search. */
  readonly options?: readonly Option[];
  /** Of a picker. */
  readonly search?: (text: string) => Promise<readonly Option[]>;
  /** Of a picker: the text of the field is then a JSON list of the values. */
  readonly many?: boolean;
  readonly required?: boolean;
  readonly help?: string;
  /** What a new form starts with. */
  readonly start?: string;
  /** Filled in from another field until somebody types here. */
  readonly follows?: { readonly field: string; readonly make: (text: string) => string };
  /** Kept under "More". */
  readonly more?: boolean;
  /** The value to send, or why it is refused; the text itself when not given. */
  readonly read?: (text: string) => Read;
}

/** What the inputs hold. A checked box holds `true`, an unchecked one nothing. */
export type Texts = Record<string, string>;
export type Values = Record<string, unknown>;
export type Problems = Readonly<Record<string, string>>;

/** The values a field for several holds as its text; empty for none. */
export const listText = (values: readonly string[]): string =>
  values.length === 0 ? '' : JSON.stringify(values);

export function listIn(text: string): string[] {
  const values: unknown = text === '' ? [] : JSON.parse(text);
  return Array.isArray(values) ? values.map(String) : [];
}

export type ReadForm =
  | { readonly ok: true; readonly values: Values }
  | { readonly ok: false; readonly problems: Problems };

/**
 * The values to send. A new record leaves out what was not filled, so the server gives its
 * default; a change, with `before`, sends only what differs.
 */
export function readForm(fields: readonly FormField[], texts: Texts, before?: Texts): ReadForm {
  const values: Values = {};
  const problems: Record<string, string> = {};
  for (const { name, control, required, read } of fields) {
    const text = texts[name] ?? '';
    if (before === undefined && text === '') {
      if (required === true) problems[name] = 'is required';
      continue;
    }
    if (before !== undefined && text === (before[name] ?? '')) continue;
    const flag = control === 'checkbox' || control === 'boolean';
    const result = read?.(text) ?? { ok: true, value: flag ? text === 'true' : text };
    if (result.ok) values[name] = result.value;
    else problems[name] = result.message;
  }
  return Object.keys(problems).length === 0 ? { ok: true, values } : { ok: false, problems };
}
