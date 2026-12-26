import type { ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authStatusSchema } from '@ripplecite/shared';
import {
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Settings,
  User,
  X,
} from 'lucide-react';
import { Logo } from './Logo';
import { Button } from './ui/button';
import { apiFetch } from '../lib/api-client';
import { authClient } from '../lib/auth-client';
import { useUiStore } from '../stores/ui-store';
import { cn } from '../lib/utils';

const navItems = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/repos/new', label: 'Repositories', icon: FolderGit2, end: false },
  { to: '/app/conversations', label: 'Conversations', icon: MessageSquare, end: false },
  { to: '/app/settings', label: 'Settings', icon: Settings, end: false },
] as const;

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const authStatus = useQuery({
    queryKey: ['auth-status'],
    queryFn: async () => authStatusSchema.parse(await apiFetch<unknown>('/api/v1/auth/status')),
    retry: false,
    staleTime: 60_000,
  });

  const sessionQuery = useQuery({
    queryKey: ['session-user'],
    queryFn: async () => {
      const result = await authClient.getSession();
      return result.data?.user ?? null;
    },
    enabled: authStatus.data?.emailPassword === true,
    retry: false,
    staleTime: 30_000,
  });

  const sessionUser = sessionQuery.data ?? null;

  const handleSignOut = async () => {
    await authClient.signOut();
    queryClient.removeQueries({ queryKey: ['session-user'] });
    queryClient.removeQueries({ queryKey: ['me'] });
    onNavigate?.();
    void navigate('/login');
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-border px-4">
        <Link
          to="/app"
          onClick={onNavigate}
          className="rounded-[var(--radius-control)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Logo size={24} showWordmark />
        </Link>
        {onNavigate && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close navigation menu"
            onClick={onNavigate}
            className="md:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-1 p-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium transition-colors duration-150',
                  isActive
                    ? 'bg-surface-elevated text-foreground border border-border'
                    : 'border border-transparent text-muted-foreground hover:bg-card hover:text-foreground',
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="space-y-1 border-t border-border p-3">
        <NavLink
          to="/app/profile"
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium transition-colors duration-150',
              isActive
                ? 'bg-surface-elevated text-foreground border border-border'
                : 'border border-transparent text-muted-foreground hover:bg-card hover:text-foreground',
            )
          }
        >
          <User className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{sessionUser?.name ?? 'Profile'}</span>
        </NavLink>
        {sessionUser && (
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex w-full items-center gap-2.5 rounded-[var(--radius-control)] border border-transparent px-3 py-2 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-card hover:text-foreground cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function AppShell({ children }: { children?: ReactNode }) {
  const mobileNavOpen = useUiStore((state) => state.mobileNavOpen);
  const setMobileNavOpen = useUiStore((state) => state.setMobileNavOpen);
  const setCommandOpen = useUiStore((state) => state.setCommandOpen);
  const location = useLocation();

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-[var(--radius-control)] focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden w-52 shrink-0 border-r border-border bg-surface-secondary md:block lg:w-60">
        <SidebarNav />
      </aside>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            className="fixed inset-0 bg-background/80 cursor-pointer"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-64 border-r border-border bg-surface-secondary">
            <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-border bg-surface-secondary px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </Button>
            <Link to="/app" className="md:hidden">
              <Logo size={22} showWordmark />
            </Link>
            <span className="hidden truncate font-mono text-xs text-muted-foreground md:inline">
              {location.pathname}
            </span>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCommandOpen(true)}
            aria-label="Open search palette"
            className="gap-2 text-muted-foreground"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Search…</span>
            <kbd className="hidden rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline">
              Ctrl K
            </kbd>
          </Button>
        </header>

        <main id="main-content" className="flex-1 overflow-x-hidden p-4 md:p-6">
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  );
}
