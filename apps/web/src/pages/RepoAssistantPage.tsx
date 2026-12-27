import { useState } from 'react';
import { useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, MessageSquare, Plus, Send, Trash2 } from 'lucide-react';
import type { AiStatusResponse, ConversationSummary, MessageDto } from '@ripplecite/shared';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { EmptyState } from '../components/EmptyState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { useToastStore } from '../stores/toast-store';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export function RepoAssistantPage() {
  const { id: repoId = '' } = useParams();
  const queryClient = useQueryClient();
  const toast = useToastStore((s) => s.push);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [acceptConsent, setAcceptConsent] = useState(false);

  const statusQuery = useQuery({
    queryKey: ['ai-status'],
    queryFn: () => fetchJson<AiStatusResponse>('/api/v1/ai/status'),
  });

  const listQuery = useQuery({
    queryKey: ['conversations', repoId],
    enabled: Boolean(repoId),
    queryFn: () =>
      fetchJson<{ conversations: ConversationSummary[] }>(
        `/api/v1/conversations?repositoryId=${repoId}`,
      ),
  });

  const activeId = selectedId ?? listQuery.data?.conversations[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['conversation', activeId],
    enabled: Boolean(activeId),
    queryFn: () =>
      fetchJson<ConversationSummary & { messages: MessageDto[] }>(
        `/api/v1/conversations/${activeId}`,
      ),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      fetchJson<ConversationSummary>('/api/v1/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repositoryId: repoId, title: 'New conversation' }),
      }),
    onSuccess: (conv) => {
      setSelectedId(conv.id);
      void queryClient.invalidateQueries({ queryKey: ['conversations', repoId] });
    },
    onError: (err: unknown) => {
      toast({
        tone: 'danger',
        title: 'Unable to create conversation',
        description: err instanceof Error ? err.message : 'Request failed',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => fetchJson(`/api/v1/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: ['conversations', repoId] });
    },
  });

  const sendMutation = useMutation({
    mutationFn: () =>
      fetchJson(`/api/v1/conversations/${activeId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: message.trim(), acceptFreeTierConsent: acceptConsent }),
      }),
    onSuccess: () => {
      setMessage('');
      void queryClient.invalidateQueries({ queryKey: ['conversation', activeId] });
    },
    onError: (err: unknown) => {
      toast({
        tone: 'warning',
        title: 'Assistant unavailable',
        description: err instanceof Error ? err.message : 'Unable to send message',
      });
    },
  });

  if (statusQuery.isLoading) {
    return <Skeleton className="h-40 w-full" />;
  }

  const status = statusQuery.data;

  return (
    <div className="space-y-4">
      <Card className="space-y-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-brand-text" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">AI Assistant & Retrieval</h2>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge
              variant={status?.configured ? 'success' : 'warning'}
              label={status?.configured ? 'Gemini configured' : 'Not configured'}
            />
            <StatusBadge variant="neutral" label={`Policy: ${status?.dataPolicy ?? 'free'}`} />
          </div>
        </div>
        {!status?.configured && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span>
              Set GEMINI_API_KEY, GEMINI_CHAT_MODEL, and GEMINI_EMBEDDING_MODEL to enable AI chat.
              Indexing, Brain Map, Impact, Change Contracts, Docs, and Insights work without AI.
            </span>
          </p>
        )}
        {status?.requiresConsentForPrivate && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={acceptConsent}
              onChange={(e) => setAcceptConsent(e.target.checked)}
            />
            <span>
              I consent to sending private repository content under the free AI_DATA_POLICY.
            </span>
          </label>
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-[240px_1fr]">
        <Card className="space-y-3 p-3">
          <Button
            type="button"
            size="sm"
            className="w-full"
            disabled={createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New conversation</span>
          </Button>
          <ul className="space-y-1">
            {(listQuery.data?.conversations ?? []).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`flex-1 truncate rounded-[var(--radius-control)] px-2 py-1.5 text-left text-xs ${
                    c.id === activeId
                      ? 'bg-surface-elevated text-foreground'
                      : 'text-muted-foreground hover:bg-surface-secondary'
                  }`}
                >
                  {c.title}
                </button>
                <button
                  type="button"
                  aria-label="Delete conversation"
                  onClick={() => deleteMutation.mutate(c.id)}
                  className="p-1 text-muted-foreground hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="flex min-h-[320px] flex-col justify-between p-4">
          {!activeId ? (
            <EmptyState
              icon={<MessageSquare className="h-5 w-5" />}
              title="No conversation selected"
              description="Create a conversation to ask grounded questions about this repository."
            />
          ) : (
            <div className="flex-1 space-y-3 overflow-y-auto pb-4">
              {(detailQuery.data?.messages ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Ask a question about files, dependencies, impact, or architecture.
                </p>
              ) : (
                detailQuery.data?.messages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-[var(--radius-control)] border border-border bg-surface-secondary p-3 text-xs"
                  >
                    <div className="mb-1 font-medium text-foreground capitalize">{m.role}</div>
                    <p className="whitespace-pre-wrap text-muted-foreground">{m.content}</p>
                  </div>
                ))
              )}
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-border pt-3">
            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ask about this repository..."
              disabled={!activeId}
              className="flex-1 rounded-[var(--radius-control)] border border-border bg-surface-secondary px-3 py-1.5 text-xs text-foreground"
            />
            <Button
              type="button"
              size="sm"
              disabled={!activeId || !message.trim() || sendMutation.isPending}
              onClick={() => sendMutation.mutate()}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Send</span>
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
