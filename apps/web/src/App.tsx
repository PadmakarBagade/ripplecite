import { APP_TAGLINE } from '@ripplecite/shared';

export function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-16">
      <section className="w-full max-w-lg rounded-[10px] border border-[var(--rc-border)] bg-[var(--rc-surface)] p-8">
        <p className="font-mono text-xs uppercase tracking-widest text-[var(--rc-impact-modified)]">
          Phase 0 Scaffold
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--rc-text)]">
          Ripplecite
        </h1>
        <p className="mt-2 text-sm text-[var(--rc-text-muted)]">{APP_TAGLINE}</p>
        <p className="mt-6 border-t border-[var(--rc-border)] pt-4 text-xs text-[var(--rc-text-muted)]">
          Workspace scaffold ready. Design system, authentication, indexing, and analysis modules
          are implemented in Phases 1–11.
        </p>
      </section>
    </main>
  );
}
