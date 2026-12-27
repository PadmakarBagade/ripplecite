import { MessageSquare, Settings } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

export function ConversationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Conversations"
        description="Search, filter, rename, or delete repository conversations."
      />
      <EmptyState
        icon={<MessageSquare className="h-5 w-5" />}
        title="Open a repository to start a conversation"
        description="Source-grounded AI conversations are scoped per repository under the Assistant tab."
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
        title="Manage settings per profile or repository"
        description="GitHub connections, AI privacy consent, and exclusion controls are available in Profile and each repository workspace."
      />
    </div>
  );
}
