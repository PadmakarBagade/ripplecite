import { useState } from 'react';
import { useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Download, Save, Trash2 } from 'lucide-react';
import type { DocumentDetail, DocumentSummary, DocumentType } from '@ripplecite/shared';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { useToastStore } from '../stores/toast-store';

const DOC_TYPES: Array<{ id: DocumentType; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'readme', label: 'README' },
  { id: 'installation', label: 'Installation' },
  { id: 'tech_stack', label: 'Technology stack' },
  { id: 'folder_structure', label: 'Folder structure' },
  { id: 'api_reference', label: 'API reference' },
  { id: 'database_schema', label: 'Database schema' },
  { id: 'architecture', label: 'Architecture (Mermaid)' },
  { id: 'onboarding', label: 'Onboarding guide' },
];

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export function RepoDocsPage() {
  const { id: repoId = '' } = useParams();
  const queryClient = useQueryClient();
  const toast = useToastStore((s) => s.push);

  const [docType, setDocType] = useState<DocumentType>('architecture');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftContent, setDraftContent] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['documents', repoId],
    enabled: Boolean(repoId),
    queryFn: () =>
      fetchJson<{ documents: DocumentSummary[] }>(`/api/v1/repositories/${repoId}/documents`),
  });

  const activeId = selectedId ?? listQuery.data?.documents[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['document', activeId],
    enabled: Boolean(activeId),
    queryFn: () => fetchJson<DocumentDetail>(`/api/v1/documents/${activeId}`),
  });

  const generateMutation = useMutation({
    mutationFn: (confirmOverwrite = false) =>
      fetchJson<DocumentDetail>(`/api/v1/repositories/${repoId}/documents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: docType, confirmOverwrite }),
      }),
    onSuccess: (doc) => {
      setSelectedId(doc.id);
      setDraftContent(null);
      void queryClient.invalidateQueries({ queryKey: ['documents', repoId] });
      void queryClient.invalidateQueries({ queryKey: ['document', doc.id] });
      toast({ tone: 'success', title: `Generated ${doc.title}` });
    },
    onError: (err: unknown) => {
      toast({
        tone: 'warning',
        title: 'Document generation blocked',
        description: err instanceof Error ? err.message : 'Unable to generate document',
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (content: string) =>
      fetchJson<DocumentDetail>(`/api/v1/documents/${activeId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      }),
    onSuccess: (doc) => {
      setDraftContent(null);
      void queryClient.invalidateQueries({ queryKey: ['document', doc.id] });
      void queryClient.invalidateQueries({ queryKey: ['documents', repoId] });
      toast({ tone: 'success', title: 'Saved new document version' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (docId: string) => fetchJson(`/api/v1/documents/${docId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSelectedId(null);
      setDraftContent(null);
      void queryClient.invalidateQueries({ queryKey: ['documents', repoId] });
    },
  });

  if (listQuery.isLoading) return <Skeleton className="h-48 w-full" />;
  if (listQuery.isError) {
    return (
      <ErrorState
        title="Unable to load documents"
        message={listQuery.error instanceof Error ? listQuery.error.message : 'Request failed'}
      />
    );
  }

  const active = detailQuery.data;
  const editorValue = draftContent ?? active?.content ?? '';

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <BookOpen className="h-4 w-4 text-brand-text" aria-hidden="true" />
          <select
            value={docType}
            onChange={(e) => setDocType(e.target.value as DocumentType)}
            aria-label="Select documentation type"
            className="rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 text-xs text-foreground"
          >
            {DOC_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            disabled={generateMutation.isPending}
            onClick={() => generateMutation.mutate(false)}
          >
            {generateMutation.isPending ? 'Generating...' : 'Generate document'}
          </Button>
        </div>
        <span className="text-xs text-muted-foreground">
          Built deterministically from extracted graph data (no AI key required).
        </span>
      </Card>

      {!active ? (
        <EmptyState
          icon={<BookOpen className="h-5 w-5" />}
          title="No generated documents yet"
          description="Choose one of the 9 document types above to generate versioned Markdown from the indexed repository."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-[240px_1fr]">
          <Card className="space-y-1 p-3">
            {(listQuery.data?.documents ?? []).map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(d.id);
                    setDraftContent(null);
                  }}
                  className={`flex-1 truncate rounded-[var(--radius-control)] px-2 py-1.5 text-left text-xs ${
                    d.id === activeId
                      ? 'bg-surface-elevated text-foreground'
                      : 'text-muted-foreground hover:bg-surface-secondary'
                  }`}
                >
                  {d.title}
                </button>
                <button
                  type="button"
                  aria-label="Delete document"
                  onClick={() => deleteMutation.mutate(d.id)}
                  className="p-1 text-muted-foreground hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </Card>

          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">{active.title}</h3>
                {active.editedByUser && <StatusBadge variant="brand" label="User edited" />}
                <span className="font-mono text-xs text-muted-foreground">
                  v{active.versions[0]?.version ?? 1}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={draftContent === null || saveMutation.isPending}
                  onClick={() => saveMutation.mutate(editorValue)}
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save edit</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => window.open(`/api/v1/documents/${active.id}/export`, '_blank')}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export .md</span>
                </Button>
              </div>
            </div>
            <textarea
              value={editorValue}
              onChange={(e) => setDraftContent(e.target.value)}
              rows={18}
              className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary p-3 font-mono text-xs text-foreground"
            />
          </Card>
        </div>
      )}
    </div>
  );
}

