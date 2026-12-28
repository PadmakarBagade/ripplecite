import { Link } from 'react-router';
import { APP_TAGLINE } from '@ripplecite/shared';
import { ArrowRight, FileCheck2, GitCompareArrows, Lock, Network, ShieldAlert } from 'lucide-react';
import { Logo } from '../components/Logo';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';

const steps = [
  {
    step: '01',
    title: 'Connect a repository',
    description:
      'Install the read-only GitHub App or paste a public GitHub URL. Select the branch to track.',
  },
  {
    step: '02',
    title: 'Build the relationship graph',
    description:
      'Deterministic static analysis extracts files, symbols, routes, services, and data models with exact evidence lines.',
  },
  {
    step: '03',
    title: 'Predict change impact',
    description:
      'Run what-if analysis or compare commits to see modified, direct, indirect, and unconfirmed impacts.',
  },
  {
    step: '04',
    title: 'Close the Change Contract',
    description:
      'Freeze planned changes and protected items before editing, then reconcile what was handled, missed, or unplanned.',
  },
];

const limits = [
  'Static analysis never runs your code, tests, or build scripts — external package types remain unresolved.',
  'Only TypeScript/JavaScript get deep symbol analysis; Python is structural; other languages are inventory and search.',
  'Ripplecite never claims a change is "safe" or that a file "is broken."',
  'Optional AI explanations require explicit configuration and data-policy consent.',
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface-secondary">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="rounded-[var(--radius-control)]">
            <Logo size={26} showWordmark />
          </Link>
          <nav aria-label="Landing navigation" className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/register">Get started</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-20 px-4 py-16 sm:px-6 sm:py-24">
        {/* Hero */}
        <section className="max-w-3xl space-y-6">
          <p className="font-mono text-xs uppercase tracking-widest text-impact-modified">
            Static Relationship Graph &amp; Change Contracts
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
            {APP_TAGLINE}
          </h1>
          <p className="max-w-2xl text-base text-muted-foreground">
            Ripplecite connects to a GitHub repository, maps how files, symbols, routes, services,
            and data models depend on each other, shows what may be affected before or after a
            change, and verifies every edit against a frozen Change Contract.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button asChild size="lg">
              <Link to="/register">
                <span>Create an account</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link to="/app">Open workspace</Link>
            </Button>
          </div>
          <div className="grid gap-4 pt-4 sm:grid-cols-3">
            <figure className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-secondary">
              <img
                src="/screenshots/brain-map.png"
                alt="Ripplecite Brain Map workspace view"
                className="aspect-video w-full object-cover"
              />
              <figcaption className="px-3 py-2 text-xs text-muted-foreground">
                Brain Map — multi-view dependency graph
              </figcaption>
            </figure>
            <figure className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-secondary">
              <img
                src="/screenshots/impact-analysis.png"
                alt="Ripplecite Change Impact Analysis view"
                className="aspect-video w-full object-cover"
              />
              <figcaption className="px-3 py-2 text-xs text-muted-foreground">
                Impact Analysis — what-if &amp; commit diff
              </figcaption>
            </figure>
            <figure className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-secondary">
              <img
                src="/screenshots/change-contracts.png"
                alt="Ripplecite Change Contracts and Trust Score view"
                className="aspect-video w-full object-cover"
              />
              <figcaption className="px-3 py-2 text-xs text-muted-foreground">
                Change Contracts — freeze &amp; reconcile
              </figcaption>
            </figure>
          </div>
        </section>

        {/* How it works */}
        <section aria-labelledby="how-it-works" className="space-y-6">
          <h2 id="how-it-works" className="text-2xl font-semibold tracking-tight text-foreground">
            How it works
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((item) => (
              <Card key={item.step}>
                <CardHeader>
                  <span className="font-mono text-xs text-impact-modified">{item.step}</span>
                  <CardTitle>{item.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <CardDescription>{item.description}</CardDescription>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Core pillars */}
        <section aria-labelledby="pillars" className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <Network className="h-5 w-5 text-brand-text" aria-hidden="true" />
              <CardTitle>Brain Map</CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription>
                Six graph views from folder architecture to API execution flow, bounded for large
                repositories, with an equivalent list view and evidence lines for every edge.
              </CardDescription>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <GitCompareArrows className="h-5 w-5 text-impact-direct" aria-hidden="true" />
              <CardTitle>Change Impact</CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription>
                Symbol-level traversal that separates confirmed structural, user-confirmed,
                potential behavioral, inferred, and CI-verified findings.
              </CardDescription>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <FileCheck2 className="h-5 w-5 text-success" aria-hidden="true" />
              <CardTitle>Change Contract</CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription>
                Immutable plan-then-verify workflow comparing frozen predictions against actual
                commits — works completely with AI turned off.
              </CardDescription>
            </CardContent>
          </Card>
        </section>

        {/* Honest limits & security */}
        <section className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <ShieldAlert className="h-5 w-5 text-warning" aria-hidden="true" />
              <CardTitle>Honest limits</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {limits.map((line) => (
                  <li key={line} className="flex gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <Lock className="h-5 w-5 text-success" aria-hidden="true" />
              <CardTitle>Security posture</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>
                Imported repository content is treated strictly as untrusted data: git hooks,
                submodules, LFS, and symlink following are disabled, and temporary clone directories
                are deleted after every run.
              </p>
              <p>
                Secret files are excluded and remaining files are scanned and redacted before
                storage. Every query is scoped to the authenticated user.
              </p>
            </CardContent>
          </Card>
        </section>
      </main>

      <footer className="border-t border-border bg-surface-secondary py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 text-xs text-muted-foreground sm:px-6">
          <span>Ripplecite</span>
          <span>Dark-only interface · Static analysis first · Evidence on every edge</span>
        </div>
      </footer>
    </div>
  );
}
