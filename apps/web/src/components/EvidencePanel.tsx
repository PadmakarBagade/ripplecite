import { ArrowRight } from 'lucide-react';
import { CodeRef } from './CodeRef';
import { StatusBadge, type StatusBadgeVariant } from './StatusBadge';
import { Card } from './ui/card';
import { cn } from '../lib/utils';

export type EdgeConfidenceKind = 'user_confirmed' | 'resolved' | 'heuristic' | 'ai_inferred';

export interface EvidencePanelProps {
  sourceLabel: string;
  targetLabel: string;
  edgeKind: string;
  confidence: EdgeConfidenceKind;
  extractor: string;
  reason: string;
  evidencePath: string;
  startLine: number;
  endLine?: number;
  snippet?: string;
  onOpenEvidence?: () => void;
  className?: string;
}

const confidenceLabels: Record<EdgeConfidenceKind, { label: string; variant: StatusBadgeVariant }> =
  {
    user_confirmed: { label: 'User-confirmed', variant: 'user_confirmed' },
    resolved: { label: 'Resolved', variant: 'resolved' },
    heuristic: { label: 'Heuristic', variant: 'heuristic' },
    ai_inferred: { label: 'AI-inferred', variant: 'ai_inferred' },
  };

export function EvidencePanel({
  sourceLabel,
  targetLabel,
  edgeKind,
  confidence,
  extractor,
  reason,
  evidencePath,
  startLine,
  endLine,
  snippet,
  onOpenEvidence,
  className,
}: EvidencePanelProps) {
  const badge = confidenceLabels[confidence];

  return (
    <Card className={cn('min-w-0 max-w-full space-y-4 overflow-hidden p-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-foreground">
          <span className="truncate">{sourceLabel}</span>
          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="truncate">{targetLabel}</span>
        </div>
        <StatusBadge variant={badge.variant} label={badge.label} />
      </div>

      <dl className="grid grid-cols-2 gap-3 border-y border-border py-3 text-xs">
        <div>
          <dt className="text-muted-foreground">Edge kind</dt>
          <dd className="mt-0.5 font-mono text-foreground">{edgeKind}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Extractor</dt>
          <dd className="mt-0.5 font-mono text-foreground">{extractor}</dd>
        </div>
      </dl>

      <div className="space-y-2">
        <p className="text-sm text-foreground">{reason}</p>
        <CodeRef
          path={evidencePath}
          startLine={startLine}
          {...(endLine !== undefined ? { endLine } : {})}
          {...(onOpenEvidence ? { onSelect: onOpenEvidence } : {})}
        />
      </div>

      {snippet && (
        <pre className="overflow-x-auto rounded-[var(--radius-control)] border border-border bg-surface-secondary p-3 font-mono text-xs leading-5 text-foreground">
          <code>{snippet}</code>
        </pre>
      )}
    </Card>
  );
}
