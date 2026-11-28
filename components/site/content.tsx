import type { ReactNode } from 'react';

// Building blocks of the informational pages (prototype). Server components, no state.

export function PageIntro({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <header className="max-w-3xl">
      {eyebrow && <p className="text-sm font-semibold uppercase tracking-wide text-coral-text">{eyebrow}</p>}
      <h1 className="mt-2 text-3xl font-bold tracking-tight tablet:text-4xl">{title}</h1>
      {children && <div className="mt-4 text-base leading-7 text-muted-foreground tablet:text-lg">{children}</div>}
    </header>
  );
}

export function StepList({ steps }: { steps: { title: string; body: string }[] }) {
  return (
    <ol className="grid gap-4 tablet:grid-cols-2 desktop:grid-cols-3">
      {steps.map((s, i) => (
        <li key={s.title} className="rounded-lg border bg-card p-5">
          <span className="grid size-8 place-items-center rounded-full bg-secondary text-sm font-bold text-secondary-foreground">
            {i + 1}
          </span>
          <h3 className="mt-3 font-semibold">{s.title}</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

/** Questions use <details>: keyboard and screen-reader friendly without JavaScript. */
export function FaqList({ title, items }: { title: string; items: { id?: string; q: string; a: string }[] }) {
  return (
    <section className="mt-16 max-w-3xl">
      <h2 className="text-2xl font-bold">{title}</h2>
      <div className="mt-4 divide-y rounded-lg border bg-card">
        {items.map((item) => (
          <details key={item.q} id={item.id} className="group scroll-mt-24 p-4">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 font-medium">
              {item.q}
              <span aria-hidden="true" className="text-xl text-muted-foreground group-open:rotate-45">
                +
              </span>
            </summary>
            <p className="mt-2 leading-7 text-muted-foreground">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
