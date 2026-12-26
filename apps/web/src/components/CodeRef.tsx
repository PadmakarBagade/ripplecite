import { FileCode2 } from 'lucide-react';
import { cn } from '../lib/utils';

export interface CodeRefProps {
  path: string;
  startLine?: number;
  endLine?: number;
  onSelect?: () => void;
  className?: string;
}

export function CodeRef({ path, startLine, endLine, onSelect, className }: CodeRefProps) {
  const location =
    startLine !== undefined
      ? endLine !== undefined && endLine !== startLine
        ? `${path}:${startLine}-${endLine}`
        : `${path}:${startLine}`
      : path;

  const content = (
    <>
      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="truncate">{location}</span>
    </>
  );

  const classes = cn(
    'inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-0.5 font-mono text-xs text-brand-text',
    onSelect &&
      'cursor-pointer transition-colors duration-150 hover:border-border-strong hover:bg-surface-elevated',
    className,
  );

  if (onSelect) {
    return (
      <button type="button" onClick={onSelect} title={location} className={classes}>
        {content}
      </button>
    );
  }

  return (
    <span title={location} className={classes}>
      {content}
    </span>
  );
}
