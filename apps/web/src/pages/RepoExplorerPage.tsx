import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  fileDetailResponseSchema,
  fileTreeResponseSchema,
  type FileDetailResponse,
  type FileTreeResponse,
} from '@ripplecite/shared';
import { FileCode2, Network, Search } from 'lucide-react';
import { CodeRef } from '../components/CodeRef';
import { CodeViewer } from '../components/CodeViewer';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { ApiError, apiFetch } from '../lib/api-client';
import { cn } from '../lib/utils';

const MonacoEditor = lazy(() => import('@monaco-editor/react'));

export function RepoExplorerPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [treeFilter, setTreeFilter] = useState('');
  const [usePlainViewer, setUsePlainViewer] = useState(false);

  const selectedFileId = searchParams.get('file') || '';

  const treeQuery = useQuery<FileTreeResponse>({
    queryKey: ['repo-tree', id],
    queryFn: async () =>
      fileTreeResponseSchema.parse(await apiFetch<unknown>(`/api/v1/repositories/${id}/tree`)),
    enabled: Boolean(id),
    retry: false,
  });

  const activeFileId = selectedFileId || treeQuery.data?.items[0]?.id || '';

  const fileQuery = useQuery<FileDetailResponse>({
    queryKey: ['repo-file', id, activeFileId],
    queryFn: async () =>
      fileDetailResponseSchema.parse(
        await apiFetch<unknown>(`/api/v1/repositories/${id}/files/${activeFileId}`),
      ),
    enabled: Boolean(id) && Boolean(activeFileId),
    retry: false,
  });

  const filteredFiles = useMemo(() => {
    const items = treeQuery.data?.items ?? [];
    const q = treeFilter.trim().toLowerCase();
    if (!q) return items;
    return items.filter((f) => f.path.toLowerCase().includes(q));
  }, [treeFilter, treeQuery.data]);

  const selectFile = (fileId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('file', fileId);
    setSearchParams(next, { replace: true });
  };

  if (treeQuery.isLoading) {
    return <Skeleton className="h-[460px] w-full" />;
  }

  if (treeQuery.isError) {
    const apiErr = treeQuery.error instanceof ApiError ? treeQuery.error : null;
    return (
      <EmptyState
        icon={<FileCode2 className="h-5 w-5" />}
        title={
          apiErr?.status === 404
            ? 'Explorer requires an indexed snapshot'
            : 'Could not load repository files'
        }
        description={
          apiErr?.status === 404
            ? 'Run indexing from the Summary tab to browse files, symbols, and relations.'
            : treeQuery.error instanceof Error
              ? treeQuery.error.message
              : 'Request failed.'
        }
      />
    );
  }

  const detail = fileQuery.data;

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr_280px]">
      {/* File tree */}
      <Card className="min-w-0">
        <CardHeader className="p-3 pb-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={treeFilter}
              onChange={(e) => setTreeFilter(e.target.value)}
              placeholder="Filter files…"
              aria-label="Filter repository files"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent className="max-h-[560px] space-y-0.5 overflow-y-auto p-2">
          {filteredFiles.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => selectFile(f.id)}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2.5 py-1.5 text-left font-mono text-xs transition-colors duration-150 cursor-pointer',
                f.id === activeFileId
                  ? 'bg-surface-elevated text-foreground'
                  : 'text-muted-foreground hover:bg-surface-secondary hover:text-foreground',
              )}
            >
              <span className="truncate">{f.path}</span>
            </button>
          ))}
        </CardContent>
      </Card>

      {/* Code viewer */}
      <div className="min-w-0 space-y-3">
        {fileQuery.isLoading ? (
          <Skeleton className="h-[520px] w-full" />
        ) : fileQuery.isError ? (
          <ErrorState message="Could not load file contents." />
        ) : detail ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-border bg-card px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs font-medium text-foreground">
                  {detail.file.path}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {detail.file.language} · {detail.file.lines} lines · {detail.file.supportLevel}{' '}
                  support
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setUsePlainViewer((v) => !v)}
                >
                  {usePlainViewer ? 'Monaco view' : 'Plain view'}
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link to={`/app/repos/${id}/map?view=files`}>
                    <Network className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Show in Brain Map</span>
                  </Link>
                </Button>
              </div>
            </div>

            {usePlainViewer ? (
              <CodeViewer
                path={detail.file.path}
                language={detail.file.language}
                code={detail.content}
              />
            ) : (
              <div className="h-[520px] overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface-secondary">
                <Suspense
                  fallback={
                    <CodeViewer
                      path={detail.file.path}
                      language={detail.file.language}
                      code={detail.content}
                    />
                  }
                >
                  <MonacoEditor
                    height="520px"
                    theme="vs-dark"
                    language={detail.file.language === 'text' ? 'plaintext' : detail.file.language}
                    value={detail.content}
                    options={{
                      readOnly: true,
                      minimap: { enabled: false },
                      fontSize: 13,
                      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', monospace",
                      scrollBeyondLastLine: false,
                    }}
                  />
                </Suspense>
              </div>
            )}
          </>
        ) : null}
      </div>

      {/* Outline & relations */}
      <aside className="min-w-0 space-y-4">
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">Symbols ({detail?.symbols.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="max-h-56 space-y-1.5 overflow-y-auto p-4 pt-0 text-xs">
            {(detail?.symbols ?? []).length === 0 ? (
              <p className="text-muted-foreground">No symbols extracted.</p>
            ) : (
              detail?.symbols.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-foreground">{s.name}</span>
                  <StatusBadge variant="neutral" label={s.kind} />
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm">Relations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0 text-xs">
            <div>
              <p className="mb-1 text-muted-foreground">
                Incoming ({detail?.incoming.length ?? 0})
              </p>
              {(detail?.incoming ?? []).length === 0 ? (
                <p className="text-muted-foreground">None</p>
              ) : (
                <div className="space-y-1">
                  {detail?.incoming.slice(0, 10).map((e) => (
                    <div key={e.id} className="flex flex-col gap-0.5">
                      <CodeRef path={e.otherNode.filePath ?? e.otherNode.label} />
                      <span className="text-[11px] text-muted-foreground">
                        {e.kind} · {e.confidence}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <p className="mb-1 text-muted-foreground">
                Outgoing ({detail?.outgoing.length ?? 0})
              </p>
              {(detail?.outgoing ?? []).length === 0 ? (
                <p className="text-muted-foreground">None</p>
              ) : (
                <div className="space-y-1">
                  {detail?.outgoing.slice(0, 10).map((e) => (
                    <div key={e.id} className="flex flex-col gap-0.5">
                      <CodeRef path={e.otherNode.filePath ?? e.otherNode.label} />
                      <span className="text-[11px] text-muted-foreground">
                        {e.kind} · {e.confidence}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
