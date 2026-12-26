import { cn } from '../lib/utils';

export interface CoverageSegment {
  label: string;
  count: number;
  tone: 'deep' | 'structural' | 'basic' | 'skipped';
}

export interface CoverageMeterProps {
  title?: string;
  segments: readonly CoverageSegment[];
  className?: string;
}

const segmentBg: Record<CoverageSegment['tone'], string> = {
  deep: 'bg-success',
  structural: 'bg-impact-indirect',
  basic: 'bg-impact-unconfirmed',
  skipped: 'bg-warning',
};

export function CoverageMeter({
  title = 'Analysis coverage',
  segments,
  className,
}: CoverageMeterProps) {
  const total = segments.reduce((sum, seg) => sum + seg.count, 0);
  const covered = segments
    .filter((seg) => seg.tone === 'deep' || seg.tone === 'structural')
    .reduce((sum, seg) => sum + seg.count, 0);
  const pct = total > 0 ? Math.round((covered / total) * 100) : 0;

  return (
    <div
      className={cn(
        'rounded-[var(--radius-card)] border border-border bg-card p-4 space-y-3',
        className,
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-foreground">{title}</span>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {total > 0 ? `${pct}% deep/structural (${total} files)` : 'No files indexed yet'}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="flex h-2 w-full overflow-hidden rounded-[var(--radius-control)] border border-border bg-surface-secondary"
      >
        {total > 0 &&
          segments.map((seg) =>
            seg.count > 0 ? (
              <div
                key={seg.label}
                style={{ width: `${(seg.count / total) * 100}%` }}
                className={cn('h-full transition-all duration-150', segmentBg[seg.tone])}
              />
            ) : null,
          )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
        {segments.map((seg) => (
          <div key={seg.label} className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <span
                aria-hidden="true"
                className={cn('h-2 w-2 rounded-full', segmentBg[seg.tone])}
              />
              <span>{seg.label}</span>
            </dt>
            <dd className="font-mono text-foreground tabular-nums">{seg.count}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
