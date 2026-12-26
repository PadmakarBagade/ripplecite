import { Link } from 'react-router';
import { Logo } from '../components/Logo';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';

interface AuthFrameProps {
  title: string;
  description: string;
  footer: React.ReactNode;
}

function AuthFrame({ title, description, footer }: AuthFrameProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <Link to="/" className="rounded-[var(--radius-control)]">
            <Logo size={28} showWordmark />
          </Link>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="rounded-[var(--radius-control)] border border-dashed border-border bg-surface-secondary p-3 text-xs text-muted-foreground">
              Authentication (Better Auth, email verification, password reset, GitHub sign-in, and
              optional Google sign-in) is wired in Phase 2. No sign-in actions are simulated here.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/app">View workspace shell</Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link to="/">Back to home</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
        <div className="text-center text-xs text-muted-foreground">{footer}</div>
      </div>
    </main>
  );
}

export function LoginPage() {
  return (
    <AuthFrame
      title="Sign in"
      description="Access your connected GitHub repositories and Change Contracts."
      footer={
        <span>
          New to Ripplecite?{' '}
          <Link to="/register" className="text-brand-text hover:underline">
            Create an account
          </Link>
          {' · '}
          <Link to="/forgot-password" className="text-brand-text hover:underline">
            Forgot password
          </Link>
        </span>
      }
    />
  );
}

export function RegisterPage() {
  return (
    <AuthFrame
      title="Create account"
      description="Start mapping dependencies and verifying Change Contracts."
      footer={
        <span>
          Already have an account?{' '}
          <Link to="/login" className="text-brand-text hover:underline">
            Sign in
          </Link>
        </span>
      }
    />
  );
}

export function ForgotPasswordPage() {
  return (
    <AuthFrame
      title="Forgot password"
      description="Request a password reset link for your account."
      footer={
        <Link to="/login" className="text-brand-text hover:underline">
          Back to sign in
        </Link>
      }
    />
  );
}

export function ResetPasswordPage() {
  return (
    <AuthFrame
      title="Reset password"
      description="Choose a new password using the link sent to your email."
      footer={
        <Link to="/login" className="text-brand-text hover:underline">
          Back to sign in
        </Link>
      }
    />
  );
}

export function VerifyEmailPage() {
  return (
    <AuthFrame
      title="Verify email"
      description="Confirm your email address to activate your account."
      footer={
        <Link to="/login" className="text-brand-text hover:underline">
          Continue to sign in
        </Link>
      }
    />
  );
}
