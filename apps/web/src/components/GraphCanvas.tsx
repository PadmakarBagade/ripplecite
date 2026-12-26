import { useEffect, useState, type ReactNode } from 'react';
import { List, Maximize2, Minimize2, Network } from 'lucide-react';
import { Button } from './ui/button';
import { cn } from '../lib/utils';

export function EdgeLegend({ className }: { className?: string }) {
  return (
    <div
      role="region"
      aria-label="Graph edge legend"
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-surface-secondary px-4 py-2 text-xs text-muted-foreground',
        className,
      )}
    >
      <span className="inline-flex items-center gap-2">
        <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
          <line x1="0" y1="5" x2="28" y2="5" stroke="var(--rc-success)" strokeWidth="2" />
          <line x1="14" y1="1.5" x2="14" y2="8.5" stroke="var(--rc-success)" strokeWidth="2" />
        </svg>
        <span>User-confirmed</span>
      </span>
      <span className="inline-flex items-center gap-2">
        <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
          <line x1="0" y1="5" x2="28" y2="5" stroke="var(--rc-text-muted)" strokeWidth="2" />
        </svg>
        <span>Resolved</span>
      </span>
      <span className="inline-flex items-center gap-2">
        <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
          <line
            x1="0"
            y1="5"
            x2="28"
            y2="5"
            stroke="var(--rc-warning)"
            strokeWidth="2"
            strokeDasharray="5 3"
          />
        </svg>
        <span>Heuristic</span>
      </span>
      <span className="inline-flex items-center gap-2">
        <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
          <line
            x1="0"
            y1="5"
            x2="28"
            y2="5"
            stroke="var(--rc-brand-text)"
            strokeWidth="2"
            strokeDasharray="1.5 3.5"
            strokeLinecap="round"
          />
        </svg>
        <span>AI-inferred</span>
      </span>
    </div>
  );
}

export interface GraphCanvasProps {
  title: string;
  canvasContent: ReactNode;
  listContent: ReactNode;
  toolbar?: ReactNode;
  hiddenCount?: number;
  className?: string;
}

/**
 * Shared container for all graph views (docs/SPEC.md §3 & §8).
 * Always shows the edge legend, provides an equivalent list/table view,
 * and defaults to list view below 768px with an optional full-screen canvas.
 */
export function GraphCanvas({
  title,
  canvasContent,
  listContent,
  toolbar,
  hiddenCount,
  className,
}: GraphCanvasProps) {
  const [mode, setMode] = useState<'canvas' | 'list'>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return 'list';
    }
    return 'canvas';
  });
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  return (
    <section
      aria-label={title}
      className={cn(
        'flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-border bg-card',
        fullscreen && 'fixed inset-0 z-50 rounded-none border-0',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-secondary px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {hiddenCount !== undefined && hiddenCount > 0 && (
            <span className="font-mono text-xs text-muted-foreground">
              {hiddenCount} hidden by budget
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          <div
            role="group"
            aria-label="Graph display mode"
            className="inline-flex rounded-[var(--radius-control)] border border-border bg-card p-0.5"
          >
            <Button
              type="button"
              variant={mode === 'canvas' ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={mode === 'canvas'}
              onClick={() => setMode('canvas')}
            >
              <Network className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Graph</span>
            </Button>
            <Button
              type="button"
              variant={mode === 'list' ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={mode === 'list'}
              onClick={() => setMode('list')}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              <span>List</span>
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={fullscreen ? 'Exit full-screen graph' : 'Open full-screen graph'}
            onClick={() => setFullscreen((prev) => !prev)}
          >
            {fullscreen ? (
              <Minimize2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      <div className={cn('min-h-[280px] flex-1 overflow-auto p-4', fullscreen && 'h-full')}>
        {mode === 'canvas' ? canvasContent : listContent}
      </div>

      <EdgeLegend />
    </section>
  );
}
