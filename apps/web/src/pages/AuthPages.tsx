import { type FormEvent, type ReactNode, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { authStatusSchema, type AuthStatusResponse } from '@ripplecite/shared';
import { Logo } from '../components/Logo';
import { ErrorState } from '../components/ErrorState';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { authClient } from '../lib/auth-client';
import { apiFetch } from '../lib/api-client';

function useAuthStatus() {
  return useQuery<AuthStatusResponse>({
    queryKey: ['auth-status'],
    queryFn: async () => {
      const data = await apiFetch<unknown>('/api/v1/auth/status');
      return authStatusSchema.parse(data);
    },
    retry: false,
    staleTime: 60_000,
  });
}

function AuthFrame({
  title,
  description,
  footer,
  children,
}: {
  title: string;
  description: string;
  footer: ReactNode;
  children: ReactNode;
}) {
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
          <CardContent className="space-y-4">{children}</CardContent>
        </Card>
        <div className="text-center text-xs text-muted-foreground">{footer}</div>
      </div>
    </main>
  );
}

function NotConfiguredNotice({ status }: { status: AuthStatusResponse | undefined }) {
  if (!status || status.emailPassword) return null;
  return (
    <p
      role="status"
      className="rounded-[var(--radius-control)] border border-dashed border-warning/60 bg-surface-secondary p-3 text-xs text-warning"
    >
      Authentication backend is not configured yet. Start PostgreSQL and set{' '}
      <code className="font-mono">DATABASE_URL</code> and{' '}
      <code className="font-mono">BETTER_AUTH_SECRET</code> on the server to enable sign-in.
    </p>
  );
}

function SocialButtons({ status }: { status: AuthStatusResponse | undefined }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  if (!status?.github && !status?.google) return null;

  const signInWith = async (provider: 'github' | 'google') => {
    setError(null);
    setPending(provider);
    try {
      const result = await authClient.signIn.social({
        provider,
        callbackURL: `${window.location.origin}/app`,
      });
      if (result.error) {
        setError(result.error.message ?? `Could not start ${provider} sign-in.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not start ${provider} sign-in.`);
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="space-y-2 border-t border-border pt-4">
      {status.github && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={pending !== null}
          onClick={() => void signInWith('github')}
        >
          {pending === 'github' ? 'Redirecting to GitHub…' : 'Continue with GitHub'}
        </Button>
      )}
      {status.google && (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={pending !== null}
          onClick={() => void signInWith('google')}
        >
          {pending === 'google' ? 'Redirecting to Google…' : 'Continue with Google'}
        </Button>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const { data: status } = useAuthStatus();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await authClient.signIn.email({ email, password });
      if (result.error) {
        setError(result.error.message ?? 'Invalid email or password.');
        return;
      }
      void navigate('/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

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
    >
      <NotConfiguredNotice status={status} />
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="login-email" className="text-xs font-medium text-muted-foreground">
            Email
          </label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={status?.emailPassword === false}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="login-password" className="text-xs font-medium text-muted-foreground">
            Password
          </label>
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={status?.emailPassword === false}
          />
        </div>
        {error && <ErrorState title="Sign-in failed" message={error} />}
        <Button
          type="submit"
          className="w-full"
          disabled={submitting || status?.emailPassword === false}
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <SocialButtons status={status} />
    </AuthFrame>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const { data: status } = useAuthStatus();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const result = await authClient.signUp.email({
        name,
        email,
        password,
        callbackURL: `${window.location.origin}/verify-email`,
      });
      if (result.error) {
        setError(result.error.message ?? 'Could not create account.');
        return;
      }
      if (status?.emailVerificationRequired) {
        setNotice('Account created. Check your email for a verification link before signing in.');
      } else {
        void navigate('/app');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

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
    >
      <NotConfiguredNotice status={status} />
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="register-name" className="text-xs font-medium text-muted-foreground">
            Name
          </label>
          <Input
            id="register-name"
            type="text"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={status?.emailPassword === false}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="register-email" className="text-xs font-medium text-muted-foreground">
            Email
          </label>
          <Input
            id="register-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={status?.emailPassword === false}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="register-password" className="text-xs font-medium text-muted-foreground">
            Password (min 8 characters)
          </label>
          <Input
            id="register-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={status?.emailPassword === false}
          />
        </div>
        {error && <ErrorState title="Registration failed" message={error} />}
        {notice && (
          <p className="rounded-[var(--radius-control)] border border-success/60 bg-surface-secondary p-3 text-xs text-success">
            {notice}
          </p>
        )}
        <Button
          type="submit"
          className="w-full"
          disabled={submitting || status?.emailPassword === false}
        >
          {submitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <SocialButtons status={status} />
    </AuthFrame>
  );
}

export function ForgotPasswordPage() {
  const { data: status } = useAuthStatus();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await authClient.requestPasswordReset({
        email,
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (result.error) {
        setError(result.error.message ?? 'Could not request password reset.');
        return;
      }
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame
      title="Forgot password"
      description="Request a password reset link for your account."
      footer={
        <Link to="/login" className="text-brand-text hover:underline">
          Back to sign in
        </Link>
      }
    >
      <NotConfiguredNotice status={status} />
      {sent ? (
        <p className="rounded-[var(--radius-control)] border border-success/60 bg-surface-secondary p-3 text-xs text-success">
          If an account exists for {email}, a reset link has been sent (or logged in development
          when SMTP is unset).
        </p>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="forgot-email" className="text-xs font-medium text-muted-foreground">
              Email
            </label>
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={status?.emailPassword === false}
            />
          </div>
          {error && <ErrorState title="Request failed" message={error} />}
          <Button
            type="submit"
            className="w-full"
            disabled={submitting || status?.emailPassword === false}
          >
            {submitting ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
    </AuthFrame>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) {
        setError(result.error.message ?? 'Could not reset password.');
        return;
      }
      void navigate('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame
      title="Reset password"
      description="Choose a new password using the link sent to your email."
      footer={
        <Link to="/login" className="text-brand-text hover:underline">
          Back to sign in
        </Link>
      }
    >
      {!token ? (
        <ErrorState
          title="Missing reset token"
          message="Open the full reset link sent to your email address."
        />
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="reset-password" className="text-xs font-medium text-muted-foreground">
              New password (min 8 characters)
            </label>
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && <ErrorState title="Reset failed" message={error} />}
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Updating password…' : 'Update password'}
          </Button>
        </form>
      )}
    </AuthFrame>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const error = params.get('error');
  return (
    <AuthFrame
      title="Email verification"
      description="Confirm your email address to activate your account."
      footer={
        <Link to="/login" className="text-brand-text hover:underline">
          Continue to sign in
        </Link>
      }
    >
      {error ? (
        <ErrorState
          title="Verification failed"
          message="The verification link is invalid or has expired."
        />
      ) : (
        <p className="rounded-[var(--radius-control)] border border-success/60 bg-surface-secondary p-3 text-xs text-success">
          Your email verification step is complete. You can continue to sign in.
        </p>
      )}
      <Button asChild className="w-full">
        <Link to="/app">Open workspace</Link>
      </Button>
    </AuthFrame>
  );
}
