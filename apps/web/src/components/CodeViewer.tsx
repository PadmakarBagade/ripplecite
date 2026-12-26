import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from './ui/button';
import { cn } from '../lib/utils';

export interface CodeViewerProps {
  path: string;
  code: string;
  startLine?: number;
  highlightStart?: number;
  highlightEnd?: number;
  language?: string;
  className?: string;
}

export function CodeViewer({
  path,
  code,
  startLine = 1,
  highlightStart,
  highlightEnd,
  language,
  className,
}: CodeViewerProps) {
  const [copied, setCopied] = useState(false);
  const lines = code.replace(/\r\n/g, '\n').split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className={cn(
        'min-w-0 max-w-full overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-secondary',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-xs text-foreground">{path}</span>
          {language && (
            <span className="rounded-[var(--radius-control)] border border-border bg-surface-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              {language}
            </span>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={handleCopy}>
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </Button>
      </div>
      <div className="overflow-x-auto" tabIndex={0} aria-label={`Code viewer for ${path}`}>
        <pre className="m-0 py-3 font-mono text-xs leading-5 text-foreground">
          <code>
            {lines.map((line, idx) => {
              const lineNumber = startLine + idx;
              const isHighlighted =
                highlightStart !== undefined &&
                lineNumber >= highlightStart &&
                lineNumber <= (highlightEnd ?? highlightStart);
              return (
                <div
                  key={lineNumber}
                  className={cn(
                    'flex min-w-max border-l-2 px-3',
                    isHighlighted
                      ? 'border-impact-modified bg-surface-elevated'
                      : 'border-transparent',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="mr-4 inline-block w-9 shrink-0 select-none text-right text-muted-foreground tabular-nums"
                  >
                    {lineNumber}
                  </span>
                  <span className="whitespace-pre pr-4">{line || ' '}</span>
                </div>
              );
            })}
          </code>
        </pre>
      </div>
    </div>
  );
}
