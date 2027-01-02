// Plain shapes drawn for this project on a grid of 16.
const shapes = {
  menu: 'M2 4h12M2 8h12M2 12h12',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  plus: 'M8 3v10M3 8h10',
  table: 'M2 3h12v10H2zM2 6.5h12M6 6.5V13',
  model: 'M2 2h5v4H2zM9 10h5v4H9zM4.5 6v6H9',
  endpoint: 'M5 4L1.5 8 5 12M11 4l3.5 4L11 12M9 3L7 13',
  user: 'M8 8a2.75 2.75 0 1 0 0-5.5A2.75 2.75 0 0 0 8 8M2.5 14c.6-2.6 2.7-4 5.5-4s4.9 1.4 5.5 4',
  role: 'M8 1.5l5.5 2v4c0 3.4-2.2 5.8-5.5 7-3.3-1.2-5.5-3.6-5.5-7v-4z',
  job: 'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M8 4.5V8l2.5 2',
  look: 'M2 5h7M13 5h1M2 11h1M7 11h7M11 3v4M5 9v4',
  leave: 'M9 2H3v12h6M7 8h7M11.5 5.5L14 8l-2.5 2.5',
} as const;

export type IconName = keyof typeof shapes;

/** Beside words, never instead of them: screen readers skip it. */
export function Icon({ name }: { readonly name: IconName }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="size-4 shrink-0 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]"
    >
      <path d={shapes[name]} />
    </svg>
  );
}
