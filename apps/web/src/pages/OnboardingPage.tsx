import { Link } from 'react-router';
import { FolderGit2, ShieldCheck } from 'lucide-react';
import { Logo } from '../components/Logo';
import { PageHeader } from '../components/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';

export function OnboardingPage() {
  return (
    <main className="mx-auto min-h-screen max-w-4xl space-y-6 bg-background px-4 py-12 sm:px-6">
      <Link to="/" className="inline-flex rounded-[var(--radius-control)]">
        <Logo size={26} showWordmark />
      </Link>
      <PageHeader
        title="Welcome to Ripplecite"
        description="Connect a GitHub App or paste a public repository URL to run your first static index."
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <FolderGit2 className="h-5 w-5 text-brand-text" aria-hidden="true" />
            <CardTitle>Connect GitHub or import public URL</CardTitle>
          </CardHeader>
          <CardContent>
            <CardDescription>
              GitHub App installation and public URL import are implemented in Phase 3, followed by
              worker indexing in Phase 4.
            </CardDescription>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <ShieldCheck className="h-5 w-5 text-success" aria-hidden="true" />
            <CardTitle>AI data notice</CardTitle>
          </CardHeader>
          <CardContent>
            <CardDescription>
              All structural analysis (graph, impact, Change Contracts, Trust Score) works with AI
              disabled. Private repository content is never sent to Gemini on the free policy
              without explicit owner consent.
            </CardDescription>
          </CardContent>
        </Card>
      </div>
      <Button asChild variant="outline">
        <Link to="/app">Go to workspace overview</Link>
      </Button>
    </main>
  );
}
