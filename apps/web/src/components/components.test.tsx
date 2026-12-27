import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusBadge } from './StatusBadge';
import { DataTable } from './DataTable';
import { CoverageMeter } from './CoverageMeter';
import { EvidencePanel } from './EvidencePanel';
import { CodeViewer } from './CodeViewer';
import { CodeRef } from './CodeRef';
import { GraphCanvas } from './GraphCanvas';
import { ConfirmDialog } from './ConfirmDialog';
import { ErrorState } from './ErrorState';
import { ToastViewport } from './Toast';
import { toast, useToastStore } from '../stores/toast-store';

describe('shared design system components', () => {
  beforeEach(() => {
    useToastStore.getState().clear();
  });

  it('renders second visual cue glyphs on impact StatusBadges', () => {
    const { rerender } = render(<StatusBadge variant="modified" label="Modified" />);
    expect(screen.getByText('M')).toBeInTheDocument();

    rerender(<StatusBadge variant="direct" label="Direct" />);
    expect(screen.getByText('1')).toBeInTheDocument();

    rerender(<StatusBadge variant="indirect" label="Indirect" depth={3} />);
    expect(screen.getByText('3')).toBeInTheDocument();

    rerender(<StatusBadge variant="unconfirmed" label="Unconfirmed" />);
    expect(screen.getByText('?')).toBeInTheDocument();
  });

  it('sorts DataTable rows by numeric column and renders empty/loading states', () => {
    const rows = [
      { id: 'b', name: 'beta', score: 20 },
      { id: 'a', name: 'alpha', score: 5 },
    ];
    const columns = [
      { id: 'name', header: 'Name', cell: (r: (typeof rows)[number]) => r.name },
      {
        id: 'score',
        header: 'Score',
        sortValue: (r: (typeof rows)[number]) => r.score,
        cell: (r: (typeof rows)[number]) => String(r.score),
      },
    ];
    const { rerender } = render(
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} initialSortId="score" />,
    );
    const bodyRows = screen.getAllByRole('row').slice(1);
    expect(bodyRows[0]).toHaveTextContent('alpha');

    fireEvent.click(screen.getByRole('button', { name: /score/i }));
    const reversedRows = screen.getAllByRole('row').slice(1);
    expect(reversedRows[0]).toHaveTextContent('beta');

    rerender(
      <DataTable
        columns={columns}
        rows={[]}
        rowKey={(r) => r.id}
        emptyState={<p>Nothing here</p>}
      />,
    );
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
  });

  it('computes CoverageMeter percentage accurately', () => {
    render(
      <CoverageMeter
        segments={[
          { label: 'Deep', count: 3, tone: 'deep' },
          { label: 'Structural', count: 1, tone: 'structural' },
          { label: 'Basic', count: 1, tone: 'basic' },
        ]}
      />,
    );
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '80');
  });

  it('renders EvidencePanel, CodeRef, and CodeViewer highlight lines', () => {
    const onSelect = vi.fn();
    render(
      <>
        <EvidencePanel
          sourceLabel="A"
          targetLabel="B"
          edgeKind="calls"
          confidence="user_confirmed"
          extractor="manual"
          reason="Confirmed by reviewer"
          evidencePath="src/a.ts"
          startLine={10}
          endLine={12}
          onOpenEvidence={onSelect}
        />
        <CodeRef path="src/b.ts" startLine={5} />
        <CodeViewer path="src/a.ts" code={'line1\nline2'} highlightStart={2} />
      </>,
    );
    expect(screen.getByText('User-confirmed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'src/a.ts:10-12' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.getByText('src/b.ts:5')).toBeInTheDocument();
    expect(screen.getByText('line2')).toBeInTheDocument();
  });

  it('shows GraphCanvas legend and switches between graph and list view', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    render(
      <GraphCanvas
        title="Dependency graph"
        canvasContent={<div>Canvas View</div>}
        listContent={<div>List View</div>}
      />,
    );
    expect(screen.getByRole('region', { name: 'Graph edge legend' })).toBeInTheDocument();
    expect(screen.getByText('Canvas View')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByText('List View')).toBeInTheDocument();
  });

  it('renders ConfirmDialog and confirms action', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete item"
        description="Permanent action"
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders ErrorState and ToastViewport', () => {
    const onRetry = vi.fn();
    toast({ tone: 'success', title: 'Saved' });
    render(
      <>
        <ErrorState message="Request failed" requestId="req-9" onRetry={onRetry} />
        <ToastViewport />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });
});
