import { NavLink, Outlet, useParams } from 'react-router';
import { GitBranch, RefreshCw } from 'lucide-react';
import { Button } from './ui/button';
import { cn } from '../lib/utils';

const repoTabs = [
  { segment: '', label: 'Summary', end: true },
  { segment: 'map', label: 'Brain Map', end: false },
  { segment: 'impact', label: 'Impact', end: false },
  { segment: 'contracts', label: 'Contracts', end: false },
  { segment: 'explorer', label: 'Explorer', end: false },
  { segment: 'assistant', label: 'Assistant', end: false },
  { segment: 'docs', label: 'Docs', end: false },
  { segment: 'insights', label: 'Insights', end: false },
] as const;

export function RepoShell() {
  const { id } = useParams<{ id: string }>();
  const basePath = `/app/repos/${encodeURIComponent(id ?? '')}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-border pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-mono text-sm font-medium text-foreground">
              Repository: {id}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground">
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Not synced</span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled
              title="Available once repository indexing is wired in Phase 4"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sync now</span>
            </Button>
          </div>
        </div>

        <nav aria-label="Repository sections" className="-mb-3 flex gap-1 overflow-x-auto pb-0">
          {repoTabs.map((tab) => {
            const to = tab.segment ? `${basePath}/${tab.segment}` : basePath;
            return (
              <NavLink
                key={tab.label}
                to={to}
                end={tab.end}
                className={({ isActive }) =>
                  cn(
                    'whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors duration-150',
                    isActive
                      ? 'border-brand text-foreground'
                      : 'border-transparent text-muted-foreground hover:border-border-strong hover:text-foreground',
                  )
                }
              >
                {tab.label}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <Outlet />
    </div>
  );
}
