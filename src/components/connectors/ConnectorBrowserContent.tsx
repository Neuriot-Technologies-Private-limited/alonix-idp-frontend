import React, { useState, useCallback, useEffect } from 'react';
import {
  Network, Mail, FolderOpen, Server, ChevronRight, Home,
  File, Folder, Loader2, AlertCircle, RefreshCw,
  Zap, Search, LayoutGrid, X,
  Plug, Pause, Play,
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  browseConnector,
  ingestFile,
  listMailboxes,
  listMailboxesForGroup,
  listOrgConnectors,
  pauseConnector,
  resumeConnector,
} from '../../services/connectorBrowserApi';
import type { BrowseResult, ConnectorItem, Mailbox, OrgConnector } from '../../services/connectorBrowserApi';
import EmailMailroomView from './email/EmailMailroomView';
import EmailMailboxConnectForm from './email/EmailMailboxConnectForm';
import { useAuthStore } from '../../stores/authStore';
import { cn } from '../../utils/cn';
import { quotaErrorMessage } from '../../utils/billingQuota';
import { billingSubscriptionQueryKey, useOrgQuota } from '../../hooks/useOrgQuota';
import { refreshDocumentsAfterConnectorIngest } from '../../utils/connectorIngestFeedback';
import {
  failOptimisticConnectorDocuments,
  optimisticAppendConnectorDocuments,
} from '../../utils/connectorIngestOptimistic';

export interface ConnectorBrowserContentProps {
  /** Full page hero vs compact modal header */
  variant: 'page' | 'modal';
  onClose?: () => void;
  /** Deep-link / admin “open in documents” — selects connector when set */
  initialConnectorId?: string | null;
  onViewIngestedDocuments?: (connectorId: string) => void;
}

const TYPE_META: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  EMAIL:      { icon: <Mail className="w-4 h-4" />,       color: 'text-sky-400 bg-sky-400/10',     label: 'Email' },
  SHAREPOINT: { icon: <FolderOpen className="w-4 h-4" />, color: 'text-emerald-400 bg-emerald-400/10', label: 'SharePoint' },
  SFTP:       { icon: <Server className="w-4 h-4" />,     color: 'text-amber-400 bg-amber-400/10', label: 'SFTP' },
  API:        { icon: <Plug className="w-4 h-4" />,      color: 'text-cyan-300 bg-cyan-400/10',    label: 'API' },
};

function getConnectorTypeMeta(type: string): { icon: React.ReactNode; color: string; label: string } {
  const known = TYPE_META[type];
  if (known) return known;
  return {
    icon: <Network className="w-4 h-4" />,
    color: 'text-muted-foreground bg-muted/10',
    label: type ? type.replace(/_/g, ' ') : 'Connector',
  };
}

function safeBrowseErrorMessage(error: unknown): string {
  const ax = error as { response?: { data?: { error?: string; message?: string } }; message?: string };
  const fromApi = ax.response?.data?.error || ax.response?.data?.message;
  if (typeof fromApi === 'string' && fromApi.trim()) {
    const t = fromApi.trim();
    return t.length > 220 ? `${t.slice(0, 220)}…` : t;
  }
  const msg = typeof ax.message === 'string' ? ax.message.trim() : '';
  if (msg && !/^Request failed with status code \d+/i.test(msg) && msg.length < 400) return msg;
  return 'Could not load this location. Check the connection or try again.';
}

function ingestItemKey(connectorId: string, item: ConnectorItem): string {
  const id = item.id != null ? String(item.id) : '';
  const path = item.path != null ? String(item.path) : '';
  const name = item.name != null ? String(item.name) : '';
  return `${connectorId}:${id}:${path}:${name}`;
}

function formatSize(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(val?: string | number): string {
  if (!val) return '—';
  return new Date(val).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

const ConnectorBrowserContent: React.FC<ConnectorBrowserContentProps> = ({
  variant,
  onClose,
  initialConnectorId,
  onViewIngestedDocuments,
}) => {
  const context = useAuthStore((s) => s.context);
  const orgId = context?.orgId;
  const activeGroupId = context?.activeGroupId ?? null;
  const activeGroup = context?.groups.find((g) => g.groupId === activeGroupId);
  const isCompanyAdmin = context?.orgRole === 'COMPANY_ADMIN';
  const canManageMailbox =
    isCompanyAdmin || activeGroup?.role === 'GROUP_ADMIN';
  const queryClient = useQueryClient();
  const { atCap, capMessage, blocksUsage } = useOrgQuota();
  const ingestBlocked = blocksUsage || atCap('documentsMonth');
  const [ingestError, setIngestError] = useState('');

  const [selectedConnectorId, setSelectedConnectorId] = useState<string>(initialConnectorId || '');
  const [selectedMailboxId, setSelectedMailboxId] = useState<string>('');
  const [currentPath, setCurrentPath] = useState<string>('');
  const [currentFolderId, setCurrentFolderId] = useState<string>('');
  const [breadcrumbs, setBreadcrumbs] = useState<{ label: string; path: string; itemId?: string }[]>([]);
  const [selectedItem, setSelectedItem] = useState<ConnectorItem | null>(null);
  const [ingestSuccessKey, setIngestSuccessKey] = useState<string>('');
  /** Files already queued this session — keeps Ingest disabled and shows status. */
  const [queuedIngestKeys, setQueuedIngestKeys] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (initialConnectorId) {
      queueMicrotask(() => {
        setSelectedConnectorId(initialConnectorId);
        setSelectedMailboxId('');
        setCurrentPath('');
        setCurrentFolderId('');
        setBreadcrumbs([]);
        setSelectedItem(null);
      });
    }
  }, [initialConnectorId]);

  const { data: connectors = [], isLoading: loadingConnectors } = useQuery<OrgConnector[]>({
    queryKey: ['connectors', orgId],
    queryFn: async () => {
      const rows = await listOrgConnectors(orgId || undefined);
      return rows.filter((c) => c.status === 'ACTIVE' || c.status === 'PAUSED');
    },
    enabled: !!orgId,
  });

  const selectedConnector = connectors.find((c) => c._id === selectedConnectorId);
  const isEmailConnector = selectedConnector?.type === 'EMAIL';

  // ── Mailboxes for EMAIL connectors ──────────────────────────────────────
  const { data: mailboxes = [], isLoading: loadingMailboxes } = useQuery<Mailbox[]>({
    queryKey: ['connector-mailboxes', selectedConnectorId],
    queryFn: () => listMailboxes(selectedConnectorId),
    enabled: !!selectedConnectorId && isEmailConnector,
    staleTime: 30000,
  });

  const { data: groupMailboxes = [], isLoading: loadingGroupMailbox } = useQuery<Mailbox[]>({
    queryKey: ['group-mailbox', orgId, activeGroupId],
    queryFn: () => listMailboxesForGroup(activeGroupId!),
    enabled: !!orgId && !!activeGroupId && isEmailConnector,
    staleTime: 30000,
  });

  const mailboxForActiveGroup = React.useMemo(() => {
    if (!activeGroupId || !selectedConnectorId) return null;
    const fromGroupQuery = groupMailboxes.find((m) => m.connectorId === selectedConnectorId);
    if (fromGroupQuery) return fromGroupQuery;
    return (
      mailboxes.find(
        (m) => String(m.groupId) === activeGroupId && m.connectorId === selectedConnectorId
      ) ?? null
    );
  }, [activeGroupId, selectedConnectorId, groupMailboxes, mailboxes]);

  // Prefer active workspace mailbox; fall back to sole accessible mailbox
  useEffect(() => {
    if (!isEmailConnector) return;
    if (mailboxForActiveGroup) {
      queueMicrotask(() => setSelectedMailboxId(mailboxForActiveGroup._id));
      return;
    }
    if (mailboxes.length === 1 && !activeGroupId) {
      queueMicrotask(() => setSelectedMailboxId(mailboxes[0]._id));
      return;
    }
    if (!loadingMailboxes && !loadingGroupMailbox) {
      queueMicrotask(() => setSelectedMailboxId(''));
    }
  }, [
    isEmailConnector,
    mailboxForActiveGroup,
    mailboxes,
    activeGroupId,
    loadingMailboxes,
    loadingGroupMailbox,
  ]);

  const selectedMailbox =
    mailboxes.find((m) => m._id === selectedMailboxId) ??
    groupMailboxes.find((m) => m._id === selectedMailboxId) ??
    mailboxForActiveGroup;

  const connectorPaused = selectedConnector?.status === 'PAUSED';
  const mailboxPaused = selectedMailbox?.status === 'PAUSED';
  const ingestionPaused = Boolean(connectorPaused || mailboxPaused);

  const pauseResumeMutation = useMutation({
    mutationFn: async (action: 'pause' | 'resume') => {
      if (!selectedConnectorId) throw new Error('No connector selected');
      return action === 'pause'
        ? pauseConnector(selectedConnectorId, orgId || undefined)
        : resumeConnector(selectedConnectorId, orgId || undefined);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['connectors', orgId] });
      void queryClient.invalidateQueries({ queryKey: ['connector-mailboxes', selectedConnectorId] });
      void queryClient.invalidateQueries({ queryKey: ['group-mailbox', orgId, activeGroupId] });
    },
    onError: (err: unknown) => {
      setIngestError(quotaErrorMessage(err, 'Failed to update connector status.'));
    },
  });

  const { data: browseData, isLoading: loadingBrowse, error: browseError, refetch } = useQuery<BrowseResult>({
    queryKey: ['connector-browse', selectedConnectorId, currentPath, currentFolderId],
    queryFn: () =>
      browseConnector(selectedConnectorId, {
        path: currentPath || undefined,
        itemId: currentFolderId || undefined,
      }),
    enabled: !!selectedConnectorId && !isEmailConnector,
    staleTime: 30000,
  });

  const ingestMutation = useMutation({
    mutationFn: (item: ConnectorItem) => {
      if (selectedConnector?.type === 'EMAIL') {
        return ingestFile(selectedConnectorId, { messageId: item.id });
      }
      if (!activeGroupId) {
        return Promise.reject(new Error('Select a workspace before ingesting from this connector.'));
      }
      return ingestFile(selectedConnectorId, {
        path: item.path,
        itemId: item.id,
        groupId: activeGroupId,
      });
    },
    onMutate: (item) => {
      const key = ingestItemKey(selectedConnectorId, item);
      setIngestError('');
      setQueuedIngestKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      setIngestSuccessKey(key);
      optimisticAppendConnectorDocuments(
        queryClient,
        [
          {
            fileName: item.name,
            connectorId: selectedConnectorId,
            connectorType: selectedConnector?.type || 'SHAREPOINT',
          },
        ],
        orgId,
        activeGroupId
      );
      return { key, fileName: item.name };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: billingSubscriptionQueryKey(orgId) });
      void refreshDocumentsAfterConnectorIngest(queryClient, orgId, undefined, activeGroupId);
    },
    onError: (err: unknown, _item, context) => {
      const message = quotaErrorMessage(err, 'Failed to queue ingest. Please try again.');
      setIngestError(message);
      if (context?.key) {
        setQueuedIngestKeys((prev) => {
          const next = new Set(prev);
          next.delete(context.key);
          return next;
        });
        if (ingestSuccessKey === context.key) setIngestSuccessKey('');
      }
      if (context?.fileName) {
        failOptimisticConnectorDocuments(
          queryClient,
          [context.fileName],
          orgId,
          activeGroupId,
          message
        );
      }
    },
  });

  const navigateTo = useCallback((path: string, label: string, itemId?: string) => {
    setCurrentPath(path);
    setCurrentFolderId(itemId || '');
    setSelectedItem(null);
    setBreadcrumbs((prev) => {
      const idx = prev.findIndex((b) => b.path === path && (b.itemId || '') === (itemId || ''));
      if (idx >= 0) return prev.slice(0, idx + 1);
      return [...prev, { label, path, itemId }];
    });
  }, []);

  const navigateHome = useCallback(() => {
    setCurrentPath('');
    setCurrentFolderId('');
    setBreadcrumbs([]);
    setSelectedItem(null);
  }, []);

  const selectConnector = useCallback((id: string) => {
    setSelectedConnectorId(id);
    setSelectedMailboxId('');
    setCurrentPath('');
    setCurrentFolderId('');
    setBreadcrumbs([]);
    setSelectedItem(null);
  }, []);

  const filteredItems = (browseData?.items || []).filter((item) =>
    !search || item.name.toLowerCase().includes(search.toLowerCase())
  );

  const isSharePointConnector = selectedConnector?.type === 'SHAREPOINT';

  const isModal = variant === 'modal';

  return (
    <div
      className={cn(
        'w-full animate-in fade-in duration-300',
        isModal ? 'max-h-[min(88vh,860px)] flex flex-col min-h-0' : 'max-w-7xl mx-auto pb-16'
      )}
    >
      {isModal ? (
        <header className="relative shrink-0 flex items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-3.5 -mx-4 -mt-4 mb-4 border-b border-border/25 dark:border-border/30 sm:-mx-5 sm:-mt-5 md:-mx-6 md:-mt-6 rounded-t-[32px] overflow-hidden bg-gradient-to-b from-surface-high/95 via-surface-high/85 to-surface-high/70 dark:from-surface-high dark:via-surface-high/95 dark:to-surface-low">
          <div
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary/[0.07] to-transparent dark:from-primary/[0.1]"
            aria-hidden
          />
          <div className="relative flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/45 bg-surface-lowest/60 text-primary shadow-inner dark:bg-surface-lowest/40">
              <Network className="h-5 w-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <h2
                id="connector-browser-title"
                className="truncate font-display text-lg font-bold tracking-tight text-foreground"
              >
                Ingest from connectors
              </h2>
              <div className="mt-0.5 flex items-center gap-2">
                <span
                  id="connector-browser-description"
                  className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/70"
                >
                  Browse connected sources · queue to pipeline
                </span>
              </div>
            </div>
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={cn(
                'relative shrink-0 flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-95',
                'border border-border/50 bg-surface-lowest/70 text-muted-foreground shadow-sm',
                'hover:border-border hover:bg-surface-lowest hover:text-foreground',
                'dark:border-border/55 dark:bg-surface-lowest/50 dark:hover:bg-surface-highest/40'
              )}
            >
              <X className="h-4 w-4" strokeWidth={2.25} aria-hidden />
            </button>
          ) : null}
        </header>
      ) : (
        <div className="mb-6 relative overflow-hidden rounded-3xl border border-border/20 dark:border-border/10 p-6 sm:p-8 shadow-2xl shadow-black/20 bg-gradient-to-br from-amber-500/10 via-surface-highest/20 to-background">
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-amber-500/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 left-1/3 h-40 w-40 rounded-full bg-primary/10 blur-3xl" />
          <div className="relative flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center">
              <Network className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-black tracking-tight text-foreground">Connector Browser</h1>
              <p className="text-sm text-muted-foreground mt-0.5">Browse and ingest files from connected sources</p>
            </div>
          </div>
        </div>
      )}

      <div
        className={cn(
          'min-h-0',
          isModal
            ? 'flex flex-1 min-h-[420px] min-w-0 flex-col overflow-hidden rounded-2xl border-2 border-border/50 bg-surface-lowest shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)] dark:border-border/55 dark:bg-surface-low dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] lg:flex-row divide-y divide-border/65 dark:divide-border/75 lg:divide-y-0 lg:divide-x-2 lg:divide-primary/35 dark:lg:divide-primary/28'
            : 'grid grid-cols-1 gap-4 lg:grid-cols-[280px_1fr_300px] min-h-[600px]'
        )}
      >
        <aside
          className={cn(
            'overflow-hidden flex flex-col min-h-0',
            isModal
              ? 'shrink-0 border-0 bg-surface-lowest/90 dark:bg-surface-lowest/80 lg:w-[min(260px,32vw)]'
              : 'rounded-2xl border border-border/15 bg-surface-lowest dark:bg-surface-highest/5'
          )}
        >
          <div
            className={cn(
              'px-4 py-3 shrink-0 border-b',
              isModal ? 'border-border/35 bg-surface-high/25 dark:border-border/45 dark:bg-surface-high/15' : 'border-border/10'
            )}
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Connectors</p>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1 min-h-0">
            {loadingConnectors ? (
              <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground/40" /></div>
            ) : connectors.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                <Network className="h-8 w-8 text-muted-foreground/20 mb-2" />
                <p className="text-xs text-muted-foreground">No connectors available.<br />Ask your admin to set one up.</p>
              </div>
            ) : connectors.map((c) => {
              const meta = getConnectorTypeMeta(c.type);
              const isSelected = c._id === selectedConnectorId;
              const isPaused = c.status === 'PAUSED';
              return (
                <button
                  key={c._id}
                  type="button"
                  onClick={() => selectConnector(c._id)}
                  className={cn(
                    'w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left transition-all',
                    isSelected
                      ? 'bg-primary/10 border border-primary/20'
                      : 'hover:bg-surface-highest/10 border border-transparent'
                  )}
                >
                  <div className={cn('h-8 w-8 rounded-lg flex items-center justify-center shrink-0', meta.color)}>
                    {meta.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-sm font-bold truncate', isSelected ? 'text-primary' : 'text-foreground')}>{c.name}</p>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wider">
                      {meta.label}
                      {isPaused ? ' · Paused' : ''}
                    </p>
                  </div>
                  {isPaused ? (
                    <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                      Paused
                    </span>
                  ) : null}
                  {isSelected && <ChevronRight className="w-3.5 h-3.5 text-primary shrink-0" />}
                </button>
              );
            })}
          </div>
          {isCompanyAdmin && selectedConnectorId && selectedConnector ? (
            <div className="shrink-0 border-t border-border/30 p-2">
              <button
                type="button"
                id={`browser-pause-resume-${selectedConnectorId}`}
                disabled={pauseResumeMutation.isPending || selectedConnector.status === 'ERROR'}
                onClick={() => {
                  setIngestError('');
                  pauseResumeMutation.mutate(connectorPaused ? 'resume' : 'pause');
                }}
                className={cn(
                  'w-full inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50',
                  connectorPaused
                    ? 'bg-success/10 text-success hover:bg-success/15'
                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15'
                )}
              >
                {pauseResumeMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : connectorPaused ? (
                  <Play className="w-3.5 h-3.5" />
                ) : (
                  <Pause className="w-3.5 h-3.5" />
                )}
                {connectorPaused ? 'Resume connector' : 'Pause connector'}
              </button>
            </div>
          ) : null}
        </aside>

        {isEmailConnector && selectedConnectorId ? (
          <div
            className={cn(
              'overflow-hidden flex flex-col min-h-0 min-w-0 flex-1',
              isModal
                ? 'border-0 bg-surface-high/40 dark:bg-surface-highest/[0.18]'
                : 'rounded-2xl border border-border/15 bg-surface-lowest dark:bg-surface-highest/5 lg:col-span-2'
            )}
          >
            {/* Mailbox picker — company admin with multiple workspaces */}
            {selectedMailboxId && mailboxes.length > 1 && (
              <div className="shrink-0 border-b border-border/25 bg-surface-high/20 px-4 py-3 flex flex-wrap items-center gap-2">
                <Mail className="w-4 h-4 text-sky-400 shrink-0" />
                <span className="text-xs font-bold text-foreground">Mailbox:</span>
                <div className="flex flex-wrap gap-1.5">
                  {mailboxes.map((mb) => (
                    <button
                      key={mb._id}
                      type="button"
                      onClick={() => setSelectedMailboxId(mb._id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-all',
                        selectedMailboxId === mb._id
                          ? 'bg-sky-400/15 border-sky-400/40 text-sky-400'
                          : 'bg-surface-highest/10 border-border/20 text-muted-foreground hover:border-border/40'
                      )}
                    >
                      <Mail className="w-3 h-3" />
                      {mb.emailAddress}
                      {mb.groupName && (
                        <span className="text-[9px] opacity-60">({mb.groupName})</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {loadingMailboxes || loadingGroupMailbox ? (
              <div className="flex-1 flex flex-col items-center justify-center min-h-[280px] gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-sky-400/60" />
                <p className="text-sm text-muted-foreground">Loading mailbox…</p>
              </div>
            ) : selectedMailboxId ? (
              <EmailMailroomView
                connectorId={selectedConnectorId}
                mailboxId={selectedMailboxId}
                connectorName={selectedMailbox?.emailAddress || selectedConnector?.name || 'Email'}
                variant={variant}
                onViewIngestedDocuments={onViewIngestedDocuments}
                ingestionPaused={ingestionPaused}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 min-h-[280px] overflow-y-auto">
                {!activeGroupId ? (
                  <div className="max-w-sm text-center space-y-3">
                    <div className="mx-auto h-12 w-12 rounded-2xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center">
                      <AlertCircle className="w-6 h-6 text-amber-400" />
                    </div>
                    <p className="font-display text-base font-bold text-foreground">Select a workspace</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      Choose your group from the workspace menu in the top bar, then connect this group&apos;s email mailbox here.
                    </p>
                  </div>
                ) : !canManageMailbox ? (
                  <div className="max-w-sm text-center space-y-3">
                    <div className="mx-auto h-12 w-12 rounded-2xl bg-surface-highest/20 border border-border/25 flex items-center justify-center">
                      <Mail className="w-6 h-6 text-muted-foreground/50" />
                    </div>
                    <p className="font-display text-base font-bold text-foreground">No mailbox for this workspace</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      Ask your group admin to connect an email inbox for{' '}
                      <span className="font-semibold text-foreground">{activeGroup?.groupName || 'this workspace'}</span>.
                    </p>
                  </div>
                ) : connectorPaused ? (
                  <div className="max-w-sm text-center space-y-3">
                    <div className="mx-auto h-12 w-12 rounded-2xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center">
                      <Pause className="w-6 h-6 text-amber-400" />
                    </div>
                    <p className="font-display text-base font-bold text-foreground">Connector paused</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      Resume this connector before connecting a mailbox or ingesting email.
                    </p>
                  </div>
                ) : (
                  <EmailMailboxConnectForm
                    orgId={orgId!}
                    groupId={activeGroupId}
                    groupName={activeGroup?.groupName}
                    connectorId={selectedConnectorId}
                    connectorName={selectedConnector?.name || 'Email connector'}
                    onSuccess={(mailbox) => setSelectedMailboxId(mailbox._id)}
                    idPrefix="ingest-modal-mailbox"
                  />
                )}
              </div>
            )}
          </div>
        ) : (
        <>
        <div
          className={cn(
            'overflow-hidden flex flex-col min-h-0 min-w-0',
            isModal
              ? 'flex-1 border-0 bg-surface-high/40 dark:bg-surface-highest/[0.18]'
              : 'rounded-2xl border border-border/15 bg-surface-lowest dark:bg-surface-highest/5'
          )}
        >
          <div
            className={cn(
              'px-4 py-3 flex items-center gap-2 shrink-0 flex-wrap border-b',
              isModal ? 'border-border/35 bg-surface-high/35 dark:border-border/45 dark:bg-surface-high/20' : 'border-border/10'
            )}
          >
            <button
              type="button"
              onClick={navigateHome}
              disabled={!selectedConnectorId}
              aria-label="Go to connector root folder"
              className="p-1.5 rounded-lg hover:bg-surface-highest/20 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30"
            >
              <Home className="w-4 h-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => refetch()}
              disabled={!selectedConnectorId || loadingBrowse}
              aria-label="Refresh folder contents"
              className="p-1.5 rounded-lg hover:bg-surface-highest/20 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30"
            >
              <RefreshCw className={cn('w-4 h-4', loadingBrowse && 'animate-spin')} aria-hidden />
            </button>

            <div className="flex items-center gap-1 flex-1 overflow-x-auto text-xs text-muted-foreground min-w-0">
              <button type="button" onClick={navigateHome} className="hover:text-foreground transition-colors shrink-0 font-medium">
                {selectedConnector?.name || 'Select a connector'}
              </button>
              {breadcrumbs.map((bc, i) => {
                const isLastCrumb = i === breadcrumbs.length - 1;
                return (
                <React.Fragment key={`${bc.path}:${bc.itemId || 'root'}`}>
                  <ChevronRight className="w-3 h-3 shrink-0" aria-hidden />
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPath(bc.path);
                      setCurrentFolderId(bc.itemId || '');
                      setBreadcrumbs((prev) => prev.slice(0, i + 1));
                      setSelectedItem(null);
                    }}
                    className="hover:text-foreground transition-colors shrink-0 font-medium truncate max-w-[120px]"
                    aria-current={isLastCrumb ? 'page' : undefined}
                  >
                    {bc.label}
                  </button>
                </React.Fragment>
                );
              })}
            </div>

            <div className="relative ml-auto">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/50 pointer-events-none" aria-hidden />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter…"
                aria-label="Filter files in current folder"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-border/20 bg-background focus:outline-none focus:ring-1 focus:ring-primary/40 w-28 sm:w-32"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto min-h-0">
            {!selectedConnectorId ? (
              <div className="flex flex-col items-center justify-center h-full min-h-[200px] py-16 text-center px-8">
                <LayoutGrid className="h-10 w-10 text-muted-foreground/15 mb-3" />
                <p className="text-sm font-medium text-muted-foreground">Select a connector on the left to browse its files</p>
              </div>
            ) : loadingBrowse ? (
              <div className="flex flex-col items-center justify-center h-full min-h-[200px] py-16">
                <Loader2 className="h-8 w-8 animate-spin text-primary/50 mb-3" />
                <p className="text-sm text-muted-foreground">Connecting…</p>
              </div>
            ) : browseError ? (
              <div className="flex flex-col items-center justify-center h-full min-h-[200px] py-16 px-8 text-center">
                <AlertCircle className="h-8 w-8 text-destructive/50 mb-3" />
                <p className="text-sm font-bold text-destructive">Connection failed</p>
                <p className="text-xs text-muted-foreground mt-1">{safeBrowseErrorMessage(browseError)}</p>
                <button type="button" onClick={() => refetch()} className="mt-4 text-xs px-3 py-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors">
                  Retry
                </button>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full min-h-[200px] py-16 text-center">
                <Folder className="h-8 w-8 text-muted-foreground/20 mb-2" />
                <p className="text-sm text-muted-foreground">This folder is empty</p>
              </div>
            ) : (
              <div className="divide-y divide-border/5">
                {filteredItems.map((item) => {
                  const isActive = selectedItem?.path === item.path && selectedItem?.id === item.id;
                  const itemKey = item.id ?? item.path ?? item.name;
                  const queued = queuedIngestKeys.has(ingestItemKey(selectedConnectorId, item));
                  return (
                    <button
                      key={itemKey}
                      type="button"
                      onClick={() => {
                        if (item.type === 'folder') {
                          if (isSharePointConnector && item.id) {
                            navigateTo(item.path || item.name, item.name, item.id);
                          } else {
                            navigateTo(item.path || item.name, item.name);
                          }
                        } else {
                          setSelectedItem(isActive ? null : item);
                        }
                      }}
                      className={cn(
                        'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-all hover:bg-surface-highest/10',
                        isActive && 'bg-primary/5 border-l-2 border-primary'
                      )}
                    >
                      <div className={cn(
                        'h-7 w-7 rounded-lg flex items-center justify-center shrink-0',
                        item.type === 'folder' ? 'bg-amber-400/10 text-amber-400' : 'bg-primary/10 text-primary'
                      )}>
                        {item.type === 'folder' ? <Folder className="w-3.5 h-3.5" /> : item.type === 'email' ? <Mail className="w-3.5 h-3.5" /> : <File className="w-3.5 h-3.5" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{item.name}</p>
                        {item.from && <p className="text-[10px] text-muted-foreground truncate">{item.from}</p>}
                      </div>
                      {queued ? (
                        <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
                          Queued
                        </span>
                      ) : null}
                      <div className="text-right shrink-0">
                        <p className="text-[10px] text-muted-foreground">{formatSize(item.size)}</p>
                        <p className="text-[10px] text-muted-foreground">{formatDate(item.mtime)}</p>
                      </div>
                      {item.type === 'folder' && <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/50 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {browseData && (
            <div
              className={cn(
                'px-4 py-2 flex items-center justify-between shrink-0 border-t',
                isModal ? 'border-border/35 dark:border-border/45' : 'border-border/10'
              )}
            >
              <p className="text-[10px] text-muted-foreground">{filteredItems.length} item{filteredItems.length !== 1 ? 's' : ''}</p>
              {selectedConnector?.config?.autoIngest !== false && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-success bg-success/10 px-2 py-0.5 rounded-full">
                  <Zap className="w-2.5 h-2.5" /> Auto-ingestion on
                </span>
              )}
            </div>
          )}
        </div>

        <aside
          className={cn(
            'overflow-hidden flex flex-col min-h-0 min-w-0',
            isModal
              ? 'shrink-0 border-0 bg-surface-lowest/90 dark:bg-surface-lowest/80 lg:w-[min(280px,34vw)]'
              : 'rounded-2xl border border-border/15 bg-surface-lowest dark:bg-surface-highest/5'
          )}
        >
          <div
            className={cn(
              'px-4 py-3 shrink-0 border-b',
              isModal ? 'border-border/35 bg-surface-high/25 dark:border-border/45 dark:bg-surface-high/15' : 'border-border/10'
            )}
          >
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">File Details</p>
          </div>

          {!selectedItem ? (
            <div className="flex-1 flex flex-col items-center justify-center px-6 text-center min-h-[160px]">
              <div className="h-12 w-12 rounded-2xl bg-surface-highest/10 flex items-center justify-center mb-3">
                <File className="w-5 h-5 text-muted-foreground/30" />
              </div>
              <p className="text-xs text-muted-foreground">Select a file to see details and ingest options</p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col p-4 gap-4 overflow-y-auto min-h-0">
              <div className="flex flex-col items-center py-4 px-2 rounded-xl bg-primary/5 border border-primary/10">
                <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center mb-2">
                  {selectedItem.type === 'email' ? <Mail className="w-6 h-6 text-primary" /> : <File className="w-6 h-6 text-primary" />}
                </div>
                <p className="text-sm font-bold text-foreground text-center break-all">{selectedItem.name}</p>
                {selectedItem.from && <p className="text-[10px] text-muted-foreground mt-1 text-center">{selectedItem.from}</p>}
              </div>

              <div className="space-y-2">
                {[
                  { label: 'Size', value: formatSize(selectedItem.size) },
                  { label: 'Modified', value: formatDate(selectedItem.mtime) },
                  { label: 'Type', value: selectedItem.type },
                  { label: 'Path', value: selectedItem.path || selectedItem.id || '—', mono: true },
                ].map(({ label, value, mono }) => (
                  <div key={label} className="flex justify-between items-start gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/60 shrink-0">{label}</span>
                    <span className={cn('text-[11px] text-foreground text-right break-all', mono && 'font-mono')}>{value}</span>
                  </div>
                ))}
              </div>

              <div className="mt-auto space-y-2">
                {(() => {
                  const selectedKey = ingestItemKey(selectedConnectorId, selectedItem);
                  const isQueued = queuedIngestKeys.has(selectedKey);
                  if (isQueued || ingestSuccessKey === selectedKey) {
                    return (
                      <div className="space-y-2">
                        <div className="flex items-center justify-center gap-2 py-3 rounded-xl bg-primary/10 border border-primary/20 text-primary text-sm font-bold">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Queued — pipeline running
                        </div>
                        <p className="text-[10px] text-muted-foreground text-center">
                          Check Documents for live ingestion status. This file stays locked here so it is not queued twice.
                        </p>
                      </div>
                    );
                  }
                  if (ingestionPaused) {
                    return (
                      <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 px-3 py-2.5 text-center">
                        <p className="text-[11px] font-semibold text-amber-400/90">
                          Connector is paused. Resume it to ingest files.
                        </p>
                      </div>
                    );
                  }
                  if (!activeGroupId) {
                    return (
                      <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 px-3 py-2.5 text-center">
                        <p className="text-[11px] font-semibold text-amber-400/90">
                          Select a workspace from the top bar to ingest into that group.
                        </p>
                      </div>
                    );
                  }
                  return (
                    <button
                      type="button"
                      id={`ingest-file-${selectedItem.id ?? selectedItem.path ?? selectedItem.name}`}
                      title={ingestBlocked ? capMessage('documentsMonth') : undefined}
                      onClick={() => {
                        if (ingestBlocked) {
                          setIngestError(capMessage('documentsMonth'));
                          return;
                        }
                        setIngestError('');
                        ingestMutation.mutate(selectedItem);
                      }}
                      disabled={ingestMutation.isPending || ingestBlocked || ingestionPaused}
                      className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-primary text-primary-foreground text-sm font-black uppercase tracking-wider hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                      {ingestMutation.isPending
                        ? <><Loader2 className="w-4 h-4 animate-spin" /> Queuing…</>
                        : <><Zap className="w-4 h-4" /> Ingest This File</>
                      }
                    </button>
                  );
                })()}
                {(ingestError || ingestMutation.isError) && (
                  <p className="text-xs text-destructive text-center">
                    {ingestError || 'Failed to queue. Please try again.'}
                  </p>
                )}
                {!queuedIngestKeys.has(ingestItemKey(selectedConnectorId, selectedItem)) ? (
                  <p className="text-[10px] text-muted-foreground text-center">
                    {activeGroupId
                      ? `File will be ingested into ${activeGroup?.groupName || 'the selected workspace'}`
                      : 'File will be processed through the AI ingestion pipeline'}
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </aside>
        </>
        )}
      </div>
    </div>
  );
};

export default ConnectorBrowserContent;
