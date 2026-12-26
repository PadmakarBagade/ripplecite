import { cn } from '../lib/utils';

export type StatusBadgeVariant =
  | 'neutral'
  | 'brand'
  | 'success'
  | 'warning'
  | 'danger'
  | 'modified'
  | 'direct'
  | 'indirect'
  | 'unconfirmed'
  | 'unaffected'
  | 'user_confirmed'
  | 'resolved'
  | 'heuristic'
  | 'ai_inferred';

export interface StatusBadgeProps {
  variant?: StatusBadgeVariant;
  label: string;
  /** Depth shown as the second cue on indirect impact badges (defaults to 2). */
  depth?: number;
  className?: string;
}

const variantClasses: Record<StatusBadgeVariant, string> = {
  neutral: 'border border-border bg-surface-elevated text-foreground',
  brand: 'border border-brand/60 bg-card text-brand-text',
  success: 'border border-success/60 bg-card text-success',
  warning: 'border border-warning/60 bg-card text-warning',
  danger: 'border border-danger/60 bg-card text-danger',
  // Impact states with distinct border styles + required glyph cue (docs/SPEC.md §3)
  modified: 'rc-impact-modified-border bg-card text-impact-modified',
  direct: 'border-2 border-impact-direct bg-card text-impact-direct',
  indirect: 'border border-impact-indirect bg-card text-impact-indirect',
  unconfirmed: 'border border-dashed border-impact-unconfirmed bg-card text-impact-unconfirmed',
  unaffected: 'border border-border bg-card text-muted-foreground opacity-30',
  // Edge confidence badges
  user_confirmed: 'border border-success/70 bg-card text-success',
  resolved: 'border border-border-strong bg-card text-foreground',
  heuristic: 'border border-dashed border-warning/70 bg-card text-warning',
  ai_inferred: 'border border-dotted border-brand/80 bg-card text-brand-text',
};

function getCueGlyph(variant: StatusBadgeVariant, depth: number): string | null {
  switch (variant) {
    case 'modified':
      return 'M';
    case 'direct':
      return '1';
    case 'indirect':
      return String(depth);
    case 'unconfirmed':
      return '?';
    case 'user_confirmed':
      return '✓';
    default:
      return null;
  }
}

export function StatusBadge({
  variant = 'neutral',
  label,
  depth = 2,
  className,
}: StatusBadgeProps) {
  const cue = getCueGlyph(variant, depth);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        variantClasses[variant],
        className,
      )}
    >
      {cue && (
        <span
          aria-hidden="true"
          className="inline-flex h-4 min-w-4 items-center justify-center rounded-[3px] border border-current px-1 font-mono text-[11px] font-semibold leading-none"
        >
          {cue}
        </span>
      )}
      <span>{label}</span>
    </span>
  );
}
