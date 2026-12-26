import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useToastStore, type ToastTone } from '../stores/toast-store';
import { cn } from '../lib/utils';

const toneClasses: Record<ToastTone, string> = {
  info: 'border-border-strong text-foreground',
  success: 'border-success/60 text-foreground',
  warning: 'border-warning/60 text-foreground',
  danger: 'border-danger/60 text-foreground',
};

function ToastIcon({ tone }: { tone: ToastTone }) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />;
    case 'danger':
      return <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />;
    default:
      return <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />;
  }
}

export function ToastViewport() {
  const items = useToastStore((state) => state.items);
  const dismiss = useToastStore((state) => state.dismiss);

  if (items.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          className={cn(
            'flex items-start justify-between gap-3 rounded-[var(--radius-card)] border bg-surface-elevated p-3.5 text-sm',
            toneClasses[item.tone],
          )}
        >
          <div className="flex items-start gap-2.5">
            <ToastIcon tone={item.tone} />
            <div className="space-y-0.5">
              <p className="font-medium leading-snug text-foreground">{item.title}</p>
              {item.description && (
                <p className="text-xs text-muted-foreground">{item.description}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => dismiss(item.id)}
            aria-label={`Dismiss notification: ${item.title}`}
            className="rounded-[var(--radius-control)] p-1 text-muted-foreground transition-colors duration-150 hover:bg-card hover:text-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
