import { useState } from 'react';
import { FolderGit2 } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CodeViewer } from '../components/CodeViewer';
import { CodeRef } from '../components/CodeRef';
import { GraphCanvas } from '../components/GraphCanvas';
import { EvidencePanel } from '../components/EvidencePanel';
import { CoverageMeter } from '../components/CoverageMeter';
import { Button } from '../components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { toast } from '../stores/toast-store';

interface SpecimenRow {
  id: string;
  symbol: string;
  path: string;
  depth: number;
  state: 'modified' | 'direct' | 'indirect' | 'unconfirmed';
}

const specimenRows: SpecimenRow[] = [
  { id: '1', symbol: 'authenticateUser', path: 'src/auth/service.ts', depth: 0, state: 'modified' },
  { id: '2', symbol: 'LoginController', path: 'src/auth/controller.ts', depth: 1, state: 'direct' },
  { id: '3', symbol: 'SessionRouter', path: 'src/routes/session.ts', depth: 2, state: 'indirect' },
  {
    id: '4',
    symbol: 'dynamicDispatch',
    path: 'src/core/dispatch.ts',
    depth: 3,
    state: 'unconfirmed',
  },
];

const sampleCode = [
  'export async function authenticateUser(email: string, password: string, tenantId: string) {',
  '  const account = await findAccountByEmail(email, tenantId);',
  '  if (!account) return null;',
  '  return verifyPassword(password, account.passwordHash);',
  '}',
].join('\n');

const columns: DataTableColumn<SpecimenRow>[] = [
  {
    id: 'symbol',
    header: 'Symbol',
    sortValue: (row) => row.symbol,
    cell: (row) => <span className="font-mono text-xs text-foreground">{row.symbol}</span>,
  },
  {
    id: 'location',
    header: 'Location',
    sortValue: (row) => row.path,
    cell: (row) => <CodeRef path={row.path} startLine={12} />,
  },
  {
    id: 'depth',
    header: 'Depth',
    align: 'right',
    sortValue: (row) => row.depth,
    cell: (row) => <span className="font-mono text-xs tabular-nums">{row.depth}</span>,
  },
  {
    id: 'status',
    header: 'Impact',
    cell: (row) => (
      <StatusBadge
        variant={row.state}
        label={row.state}
        {...(row.state === 'indirect' ? { depth: row.depth } : {})}
      />
    ),
  },
];

/**
 * Development-only showcase verifying every shared component state across
 * 1440, 768, and 375 px viewports. Excluded from production bundles.
 */
export function DesignSystemPage() {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          eyebrow="Dev Only — Excluded From Production"
          title="Design System"
          description="Dark-only token and component state verification for Phase 1."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  toast({
                    tone: 'success',
                    title: 'Toast notification',
                    description: 'Accessible live-region notification rendered.',
                  })
                }
              >
                Show toast
              </Button>
              <Button type="button" size="sm" onClick={() => setConfirmOpen(true)}>
                Open confirm dialog
              </Button>
            </>
          }
        />

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Impact &amp; confidence badges</h2>
          <div className="flex flex-wrap gap-2">
            <StatusBadge variant="modified" label="Modified" />
            <StatusBadge variant="direct" label="Direct" />
            <StatusBadge variant="indirect" label="Indirect" depth={2} />
            <StatusBadge variant="indirect" label="Indirect" depth={3} />
            <StatusBadge variant="unconfirmed" label="Unconfirmed" />
            <StatusBadge variant="unaffected" label="Unaffected" />
            <StatusBadge variant="user_confirmed" label="User-confirmed" />
            <StatusBadge variant="resolved" label="Resolved" />
            <StatusBadge variant="heuristic" label="Heuristic" />
            <StatusBadge variant="ai_inferred" label="AI-inferred" />
            <StatusBadge variant="success" label="Completed" />
            <StatusBadge variant="warning" label="Stale" />
            <StatusBadge variant="danger" label="Failed" />
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Example metric (loaded)" value={128} hint="Dev specimen" />
          <StatCard label="Example metric (loading)" value={0} loading />
          <StatCard label="Zero state" value={0} hint="Empty value" />
          <StatCard label="Formatted value" value="94%" hint="Tabular numerals" />
        </section>

        <CoverageMeter
          segments={[
            { label: 'Deep', count: 140, tone: 'deep' },
            { label: 'Structural', count: 32, tone: 'structural' },
            { label: 'Basic', count: 18, tone: 'basic' },
            { label: 'Skipped', count: 10, tone: 'skipped' },
          ]}
        />

        <Tabs defaultValue="loaded">
          <TabsList>
            <TabsTrigger value="loaded">DataTable (loaded)</TabsTrigger>
            <TabsTrigger value="loading">Loading</TabsTrigger>
            <TabsTrigger value="empty">Empty</TabsTrigger>
            <TabsTrigger value="error">Error</TabsTrigger>
          </TabsList>
          <TabsContent value="loaded">
            <DataTable
              caption="Component specimen table"
              columns={columns}
              rows={specimenRows}
              rowKey={(row) => row.id}
              initialSortId="depth"
            />
          </TabsContent>
          <TabsContent value="loading">
            <div className="space-y-2 rounded-[var(--radius-card)] border border-border bg-card p-4">
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </TabsContent>
          <TabsContent value="empty">
            <EmptyState
              icon={<FolderGit2 className="h-5 w-5" />}
              title="No matching rows"
              description="Adjust your filters to see matching items."
            />
          </TabsContent>
          <TabsContent value="error">
            <ErrorState
              message="Failed to load component specimen from server."
              requestId="dev-req-001"
              onRetry={() => toast({ tone: 'info', title: 'Retry clicked' })}
            />
          </TabsContent>
        </Tabs>

        <div className="grid gap-4 lg:grid-cols-2">
          <CodeViewer
            path="src/auth/service.ts"
            language="typescript"
            code={sampleCode}
            highlightStart={2}
            highlightEnd={3}
          />
          <EvidencePanel
            sourceLabel="LoginController"
            targetLabel="authenticateUser"
            edgeKind="calls"
            confidence="resolved"
            extractor="ts-morph"
            reason="LoginController calls authenticateUser with 2 arguments; the new signature requires 3."
            evidencePath="src/auth/controller.ts"
            startLine={42}
            endLine={44}
            snippet="const session = await authenticateUser(req.body.email, req.body.password);"
            onOpenEvidence={() => toast({ tone: 'info', title: 'Opened evidence line 42' })}
          />
        </div>

        <GraphCanvas
          title="GraphCanvas specimen"
          hiddenCount={4}
          canvasContent={
            <div className="flex h-48 items-center justify-center rounded-[var(--radius-control)] border border-dashed border-border bg-surface-secondary px-4 text-center text-sm text-muted-foreground">
              Interactive React Flow + ELK worker canvas mounts here in Phase 6.
            </div>
          }
          listContent={
            <DataTable
              caption="Graph list fallback specimen"
              columns={columns}
              rows={specimenRows}
              rowKey={(row) => row.id}
            />
          }
        />

        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Confirm specimen action"
          description="Confirm dialogs trap focus, support Escape to cancel, and distinguish destructive actions."
          confirmLabel="Confirm"
          destructive
          onConfirm={() => {
            setConfirmOpen(false);
            toast({ tone: 'warning', title: 'Action confirmed' });
          }}
        />
      </div>
    </AppShell>
  );
}
