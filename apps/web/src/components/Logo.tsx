import { cn } from '../lib/utils';

export interface LogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

/**
 * Original Ripplecite SVG logo: code brackets enclosing three connected graph
 * nodes, one amber (representing the modified origin node).
 */
export function Logo({ size = 24, showWordmark = false, className }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2 select-none', className)}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="7" fill="var(--rc-card)" />
        <rect x="0.5" y="0.5" width="31" height="31" rx="6.5" stroke="var(--rc-border)" />
        <path
          d="M8.5 9.5L4.5 16L8.5 22.5"
          stroke="var(--rc-text-muted)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M23.5 9.5L27.5 16L23.5 22.5"
          stroke="var(--rc-text-muted)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12.5 12L19.5 12M12.5 12L16 20M19.5 12L16 20"
          stroke="var(--rc-brand-secondary)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="12.5" cy="12" r="2.25" fill="var(--rc-impact-modified)" />
        <circle cx="19.5" cy="12" r="2.25" fill="var(--rc-brand)" />
        <circle cx="16" cy="20" r="2.25" fill="var(--rc-impact-indirect)" />
      </svg>
      {showWordmark && (
        <span className="text-base font-semibold tracking-tight text-foreground">Ripplecite</span>
      )}
    </span>
  );
}
