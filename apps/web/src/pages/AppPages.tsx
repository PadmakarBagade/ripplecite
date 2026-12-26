import { Link } from 'react-router';
import {
  BookOpen,
  FileCode2,
  FileCheck2,
  FolderGit2,
  GitCompareArrows,
  LayoutDashboard,
  Lightbulb,
  MessageSquare,
  Network,
  Settings,
  User,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { Button } from '../components/ui/button';

export function DashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Connected repositories, indexing activity, language distribution, and recent impact reports."
        actions={
          <Button asChild>
            <Link to="/app/repos/new">Connect repository</Link>
          </Button>
        }
      />
      <EmptyState
        icon={<LayoutDashboard className="h-5 w-5" />}
        title="No repositories indexed yet"
        description="Database-backed metrics, recent repositories, conversations, and impact reports populate here once authentication (Phase 2), GitHub (Phase 3), and indexing (Phase 4) are connected."
      />
    </div>
  );
}

export function RepoDiscoveryPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Connect a repository"
        description="Browse GitHub App installations or import a public https://github.com/{owner}/{repo} URL."
      />
      <EmptyState
        icon={<FolderGit2 className="h-5 w-5" />}
        title="GitHub integration not configured"
        description="GitHub App discovery, size pre-checks, branch selection, and SSRF-safe public URL import are implemented in Phase 3."
      />
    </div>
  );
}

export function ConversationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Conversations"
        description="Search, filter, rename, or delete repository conversations."
      />
      <EmptyState
        icon={<MessageSquare className="h-5 w-5" />}
        title="No conversations yet"
        description="Source-grounded AI conversations and citation history are implemented in Phase 8."
      />
    </div>
  );
}

export function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="GitHub connections, AI provider status and consent, exclusion patterns, and data deletion."
      />
      <EmptyState
        icon={<Settings className="h-5 w-5" />}
        title="Settings connect in Phases 2–8"
        description="No live configuration controls are rendered until Better Auth, GitHub App, and Gemini status endpoints exist."
      />
    </div>
  );
}

export function ProfilePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile"
        description="Manage your name, avatar, password, active sessions, linked accounts, and account deletion."
      />
      <EmptyState
        icon={<User className="h-5 w-5" />}
        title="Profile connects in Phase 2"
        description="Account management endpoints backed by Better Auth are added in Phase 2."
      />
    </div>
  );
}

export function RepoSummaryPage() {
  return (
    <EmptyState
      icon={<FolderGit2 className="h-5 w-5" />}
      title="Repository summary not indexed"
      description="Indexing progress, detected frameworks, coverage meter, entry points, and top dependencies appear here starting Phase 4."
    />
  );
}

export function RepoMapPage() {
  return (
    <EmptyState
      icon={<Network className="h-5 w-5" />}
      title="Brain Map requires a published snapshot"
      description="Interactive React Flow + ELK views, edge legend, filters, and list view activate in Phase 6."
    />
  );
}

export function RepoImpactPage() {
  return (
    <EmptyState
      icon={<GitCompareArrows className="h-5 w-5" />}
      title="No impact reports yet"
      description="What-if simulation, commit comparisons, before/after graph diffs, and CI checks activate in Phase 7."
    />
  );
}

export function RepoContractsPage() {
  return (
    <EmptyState
      icon={<FileCheck2 className="h-5 w-5" />}
      title="No Change Contracts yet"
      description="Create, freeze, reconcile, review, and export Change Contracts starting Phase 7A."
    />
  );
}

export function RepoExplorerPage() {
  return (
    <EmptyState
      icon={<FileCode2 className="h-5 w-5" />}
      title="Explorer requires an indexed snapshot"
      description="Virtualized file tree, lazy read-only Monaco editor, outline, and relations activate in Phase 6."
    />
  );
}

export function RepoAssistantPage() {
  return (
    <EmptyState
      icon={<MessageSquare className="h-5 w-5" />}
      title="Assistant not configured"
      description="Streaming answers with validated line citations and AI privacy gating activate in Phase 8."
    />
  );
}

export function RepoDocsPage() {
  return (
    <EmptyState
      icon={<BookOpen className="h-5 w-5" />}
      title="No generated documents yet"
      description="Generate, edit, version, and export repository documentation starting Phase 9."
    />
  );
}

export function RepoInsightsPage() {
  return (
    <EmptyState
      icon={<Lightbulb className="h-5 w-5" />}
      title="Insights require a published snapshot"
      description="Heuristic complexity, duplicates, TODOs, risky patterns, and cycles activate in Phase 9."
    />
  );
}
