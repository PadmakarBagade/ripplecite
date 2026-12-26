import type { ReactNode } from 'react';
import { Card } from './ui/card';
import { Skeleton } from './Skeleton';
import { cn } from '../lib/utils';

export interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  loading?: boolean;
  className?: string;
}

export function StatCard({ label, value, hint, icon, loading = false, className }: StatCardProps) {
  return (
    <Card className={cn('p-4', className)}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon && (
          <span className="text-muted-foreground" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-8 w-20" />
      ) : (
        <div className="mt-1 font-mono text-2xl font-semibold tracking-tight text-foreground tabular-nums">
          {value}
        </div>
      )}
      {hint && !loading && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}
