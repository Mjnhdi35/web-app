import type { Field } from '@web-app/sdk';
import type { ReactNode } from 'react';

/** Digits as people group them; a decimal arrives as text and keeps every digit. */
function grouped(text: string): string {
  const [whole = '', part] = text.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = BigInt(whole.replace('-', '')).toLocaleString('en');
  return `${sign}${digits}${part === undefined ? '' : `.${part}`}`;
}

const link = (href: string, text: string, outside = false) => (
  <a
    className="text-primary underline underline-offset-4"
    href={href}
    {...(outside ? { target: '_blank', rel: 'noreferrer' } : {})}
  >
    {text}
  </a>
);

/** Meanings without an entry are shown as they are. */
const shown: Partial<Record<NonNullable<Field['meaning']>, (text: string) => ReactNode>> = {
  money: grouped,
  percent: (text) => `${text}%`,
  yes_no: (text) => (text === 'true' ? 'Yes' : 'No'),
  email: (text) => link(`mailto:${text}`, text),
  phone: (text) => link(`tel:${text}`, text),
  link: (text) => link(text, text, true),
  color: (text) => (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="size-4 rounded border" style={{ background: text }} />
      {text}
    </span>
  ),
};

/** A value in a list, shown as what it means. */
export function FieldValue({ field, text }: { readonly field: Field; readonly text: string }) {
  const show = field.meaning === undefined ? undefined : shown[field.meaning];
  return text === '' || show === undefined ? text : show(text);
}
