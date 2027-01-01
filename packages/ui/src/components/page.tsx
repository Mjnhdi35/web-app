import type { ReactNode } from 'react';

/** What went wrong, read out when it appears. */
export function Problem({ children }: { readonly children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}

/** One screen: its heading, what can be done there, and the last refusal. */
export function Page({
  title,
  intro,
  actions,
  tabs,
  failure,
  children,
}: {
  readonly title: string;
  readonly intro?: ReactNode;
  readonly actions?: ReactNode;
  readonly tabs?: ReactNode;
  readonly failure?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight break-words">{title}</h1>
          {actions}
        </div>
        {intro !== undefined && <p className="text-sm text-muted-foreground">{intro}</p>}
        {tabs}
      </div>
      {failure !== undefined && <Problem>{failure}</Problem>}
      {children}
    </div>
  );
}

/** A part of a screen with a heading of its own. */
export function Section({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border bg-card p-4 text-card-foreground sm:p-6">
      <h2 className="font-medium">{title}</h2>
      {children}
    </section>
  );
}
