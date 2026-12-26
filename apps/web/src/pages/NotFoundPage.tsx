import { Link } from 'react-router';
import { EmptyState } from '../components/EmptyState';
import { Button } from '../components/ui/button';

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl items-center px-6 py-16">
      <EmptyState
        title="Page not found"
        description="This route does not exist, or the resource is not accessible to your account."
        className="w-full"
        action={
          <>
            <Button asChild>
              <Link to="/app">Go to overview</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/">Home</Link>
            </Button>
          </>
        }
      />
    </main>
  );
}
