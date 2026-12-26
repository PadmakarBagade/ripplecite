import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  FolderGit2,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Search,
  Settings,
  User,
} from 'lucide-react';
import { useUiStore } from '../stores/ui-store';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  to: string;
  icon: typeof LayoutDashboard;
}

const commandItems: CommandItem[] = [
  { id: 'overview', label: 'Overview', group: 'Navigation', to: '/app', icon: LayoutDashboard },
  {
    id: 'add-repo',
    label: 'Connect Repository',
    group: 'Navigation',
    to: '/app/repos/new',
    icon: Plus,
  },
  {
    id: 'conversations',
    label: 'Conversations',
    group: 'Navigation',
    to: '/app/conversations',
    icon: MessageSquare,
  },
  { id: 'settings', label: 'Settings', group: 'Navigation', to: '/app/settings', icon: Settings },
  { id: 'profile', label: 'Profile', group: 'Navigation', to: '/app/profile', icon: User },
  {
    id: 'onboarding',
    label: 'Onboarding',
    group: 'Navigation',
    to: '/onboarding',
    icon: FolderGit2,
  },
];

export function CommandPalette() {
  const open = useUiStore((state) => state.commandOpen);
  const setOpen = useUiStore((state) => state.setCommandOpen);
  const toggleCommand = useUiStore((state) => state.toggleCommand);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        toggleCommand();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCommand]);

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return commandItems;
    return commandItems.filter(
      (item) =>
        item.label.toLowerCase().includes(trimmed) || item.group.toLowerCase().includes(trimmed),
    );
  }, [query]);

  const handleSelect = (to: string) => {
    setOpen(false);
    setQuery('');
    void navigate(to);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <DialogContent className="p-0 overflow-hidden">
        <DialogHeader className="sr-only">
          <DialogTitle>Search Ripplecite</DialogTitle>
          <DialogDescription>
            Jump to pages. Repository, file, and symbol search connects in Phase 4–5.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search navigation (repositories, files & symbols activate once indexed)…"
            aria-label="Search command palette"
            className="border-0 bg-transparent px-0 focus-visible:outline-none"
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              No matching commands.
            </p>
          ) : (
            <ul className="space-y-0.5" role="listbox" aria-label="Search results">
              {filtered.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item.to)}
                      className="flex w-full items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 text-left text-sm text-foreground transition-colors duration-150 hover:bg-surface-elevated cursor-pointer"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="flex-1">{item.label}</span>
                      <span className="text-xs text-muted-foreground">{item.group}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="border-t border-border bg-surface-secondary px-4 py-2 text-xs text-muted-foreground">
          Press <kbd className="font-mono text-foreground">Esc</kbd> to close. Live repository and
          symbol search activates when indexing is configured.
        </div>
      </DialogContent>
    </Dialog>
  );
}
