import * as React from 'react';

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="fx-rise mb-7 flex flex-col gap-5 border-b-2 border-foreground/80 pb-5 sm:mb-9 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 max-w-2xl">
        {eyebrow ? (
          <p className="eyebrow mb-3 flex items-center gap-2.5">
            <span className="inline-block h-1.5 w-7 bg-accent" aria-hidden="true" />
            {eyebrow}
          </p>
        ) : null}
        <h1 className="display-title">{title}</h1>
        {description ? <p className="mt-2.5 text-[15px] leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4">
      <div>
        <h2 className="font-serif text-[23px] font-medium leading-tight tracking-[-0.01em]">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
