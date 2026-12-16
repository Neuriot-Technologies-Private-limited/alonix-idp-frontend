import React, { useEffect, useState } from 'react';
import {
  Mail, Plus, Trash2, Webhook, Loader2,
  Clock, FolderOpen, CheckCircle2,
  Server, Eye, ToggleLeft, ToggleRight, ChevronDown, Pencil, Link2,
  History, Zap, Pause, Play,
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import {
  createOrgConnector,
  deleteOrgConnector,
  fetchConnectorDeletionImpact,
  fetchGmailOAuthConfig,
  fetchOutlookOAuthConfig,
  fetchSharepointOAuthConfig,
  getSharepointOAuthStartUrl,
  listOrgConnectors,
  pauseConnector,
  resumeConnector,
  testOrgConnector,
  updateConnector,
  type OrgConnector,
  type UpdateOrgConnectorPayload,
} from '../../services/connectorBrowserApi';
import { ConnectorDeletionImpactBody } from './ConnectorDeletionImpactBody';
import { SharePointOAuthSitePicker } from './SharePointOAuthSitePicker';
import { SharePointConnectorSetup } from './SharePointConnectorSetup';
import { useAuthStore } from '../../stores/authStore';
import { quotaErrorMessage } from '../../utils/billingQuota';
import { billingSubscriptionQueryKey, useOrgQuota } from '../../hooks/useOrgQuota';
import { useAlert } from '../alert';
import { cn } from '../../utils/cn';
import {
  buildEmailConnectorConfig,
  isGmailEmailConnector,
  isOutlookEmailConnector,
} from '../../utils/emailConnectorProvider';
import type { AxiosError } from 'axios';

type Connector = OrgConnector;

type ConnectorType = 'EMAIL' | 'SHAREPOINT' | 'SFTP';

type SftpIngestionMode = 'new-only' | 'historic';
type SharepointIngestionMode = 'new-only' | 'historic';

type EmailProvider = 'gmail' | 'outlook' | 'custom';

const EMAIL_PROVIDER_PRESETS: Record<EmailProvider, { label: string; imapHost: string; imapPort: number }> = {
  gmail:   { label: 'Gmail',   imapHost: 'imap.gmail.com',           imapPort: 993 },
  outlook: { label: 'Outlook', imapHost: 'outlook.office365.com',    imapPort: 993 },
  // Kept for existing connectors / later re-enable — hidden from create UI for now.
  custom:  { label: 'Custom',  imapHost: '',                          imapPort: 993 },
};

/** Provider buttons shown in the create/edit EMAIL form (Custom hidden for now). */
const EMAIL_PROVIDERS_IN_UI: EmailProvider[] = [
  'gmail',
  'outlook',
  // 'custom',
];

export const ConnectorsPanel: React.FC = () => {
  const context = useAuthStore((s) => s.context);
  const orgId = context?.orgId;
  const { atCap, capMessage, blocksUsage } = useOrgQuota();
  const connectorBlocked = blocksUsage || atCap('connectors');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { alert: appAlert, confirm: appConfirm } = useAlert();

  const invalidateConnectorState = () => {
    queryClient.invalidateQueries({ queryKey: ['connectors', orgId] });
    void queryClient.invalidateQueries({ queryKey: billingSubscriptionQueryKey(orgId) });
  };

  // ── Modal state ──────────────────────────────────────────────────────────
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingConnector, setEditingConnector] = useState<Connector | null>(null);
  const [modalSessionKey, setModalSessionKey] = useState(0);
  const [newType, setNewType] = useState<ConnectorType>('EMAIL');
  const [emailProvider, setEmailProvider] = useState<EmailProvider>('gmail');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pausingId, setPausingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [sftpAuthType, setSftpAuthType] = useState<'password' | 'privateKey'>('password');
  const [sftpIngestionMode, setSftpIngestionMode] = useState<SftpIngestionMode>('new-only');
  const [sharepointIngestionMode, setSharepointIngestionMode] = useState<SharepointIngestionMode>('new-only');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [showAdvancedSharepoint, setShowAdvancedSharepoint] = useState(false);
  const [showSharepointAzureSetup, setShowSharepointAzureSetup] = useState(true);
  const [oauthSessionId, setOauthSessionId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: sharepointOAuthConfig } = useQuery({
    queryKey: ['sharepoint-oauth-config', orgId],
    queryFn: () => fetchSharepointOAuthConfig(orgId || undefined),
    enabled: !!orgId,
  });

  useEffect(() => {
    if (!isModalOpen || editingConnector || newType !== 'SHAREPOINT') return;
    setShowSharepointAzureSetup(!sharepointOAuthConfig?.enabled);
  }, [isModalOpen, editingConnector, newType, sharepointOAuthConfig?.enabled]);

  useEffect(() => {
    const oauthResult = searchParams.get('sharepoint_oauth');
    const session = searchParams.get('session');
    const message = searchParams.get('message');
    if (oauthResult === 'success' && session) {
      setOauthSessionId(session);
      searchParams.delete('sharepoint_oauth');
      searchParams.delete('session');
      setSearchParams(searchParams, { replace: true });
    } else if (oauthResult === 'error') {
      void appAlert({
        variant: 'danger',
        title: 'SharePoint connection failed',
        description: message || 'Microsoft authorization was not completed.',
      });
      searchParams.delete('sharepoint_oauth');
      searchParams.delete('message');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, appAlert]);

  useEffect(() => {
    const oauthResult = searchParams.get('outlook_oauth');
    const message = searchParams.get('message');
    if (!oauthResult) return;
    if (oauthResult === 'success') {
      void queryClient.invalidateQueries({ queryKey: ['connectors', orgId] });
      void queryClient.invalidateQueries({ queryKey: ['all-mailboxes', orgId] });
      void queryClient.invalidateQueries({ queryKey: ['group-mailbox'] });
      void appAlert({
        variant: 'success',
        title: 'Outlook mailbox connected',
        description: 'Microsoft authorization succeeded. Attachments will sync for that workspace.',
      });
    } else if (oauthResult === 'error') {
      void appAlert({
        variant: 'danger',
        title: 'Outlook connection failed',
        description: message || 'Microsoft sign-in was cancelled or failed. Please try again.',
      });
    }
    searchParams.delete('outlook_oauth');
    searchParams.delete('message');
    searchParams.delete('mailboxId');
    searchParams.delete('groupId');
    setSearchParams(searchParams, { replace: true });
  }, [searchParams, setSearchParams, appAlert, queryClient, orgId]);

  useEffect(() => {
    const oauthResult = searchParams.get('gmail_oauth');
    const message = searchParams.get('message');
    if (!oauthResult) return;
    if (oauthResult === 'success') {
      void queryClient.invalidateQueries({ queryKey: ['connectors', orgId] });
      void queryClient.invalidateQueries({ queryKey: ['all-mailboxes', orgId] });
      void queryClient.invalidateQueries({ queryKey: ['group-mailbox'] });
      void appAlert({
        variant: 'success',
        title: 'Gmail mailbox connected',
        description: 'Google authorization succeeded. Attachments will sync for that workspace.',
      });
    } else if (oauthResult === 'error') {
      void appAlert({
        variant: 'danger',
        title: 'Gmail connection failed',
        description: message || 'Google sign-in was cancelled or failed. Please try again.',
      });
    }
    searchParams.delete('gmail_oauth');
    searchParams.delete('message');
    searchParams.delete('mailboxId');
    searchParams.delete('groupId');
    setSearchParams(searchParams, { replace: true });
  }, [searchParams, setSearchParams, appAlert, queryClient, orgId]);

  const { data: outlookOAuthConfig } = useQuery({
    queryKey: ['outlook-oauth-config', orgId],
    queryFn: () => fetchOutlookOAuthConfig(orgId || undefined),
    enabled: !!orgId,
  });
  const { data: gmailOAuthConfig } = useQuery({
    queryKey: ['gmail-oauth-config', orgId],
    queryFn: () => fetchGmailOAuthConfig(orgId || undefined),
    enabled: !!orgId,
  });
  const {
    data: connectors = [],
    isLoading,
    isError: connectorsLoadError,
    error: connectorsError,
    refetch: refetchConnectors,
  } = useQuery<Connector[]>({
    queryKey: ['connectors', orgId],
    queryFn: () => listOrgConnectors(orgId || undefined),
    enabled: !!orgId,
  });

  // ── Mutations ─────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (payload: Parameters<typeof createOrgConnector>[0]) =>
      createOrgConnector(payload, orgId || undefined),
    onSuccess: () => {
      invalidateConnectorState();
      closeModal();
      appAlert({
        variant: 'success',
        title: 'Connector created',
        description: 'You can now attach group mailboxes or browse files from Documents.',
      });
    },
    onError: (err: unknown) => {
      appAlert({
        variant: 'danger',
        title: 'Could not create connector',
        description: quotaErrorMessage(err, 'Connector creation failed.'),
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateOrgConnectorPayload }) =>
      updateConnector(id, payload, orgId || undefined),
    onSuccess: () => {
      invalidateConnectorState();
      closeModal();
      appAlert({
        variant: 'success',
        title: 'Connector updated',
        description: 'Connector settings and credentials were saved.',
      });
    },
    onError: (err: unknown) => {
      appAlert({
        variant: 'danger',
        title: 'Could not update connector',
        description: quotaErrorMessage(err, 'Connector update failed.'),
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteOrgConnector(id, orgId || undefined),
    onSuccess: () => {
      invalidateConnectorState();
      setDeletingId(null);
      appAlert({
        variant: 'success',
        title: 'Connector removed',
        description: 'Connector quota has been freed. You can add a new one anytime.',
      });
    },
    onError: (err: unknown) => {
      setDeletingId(null);
      const ax = err as AxiosError<{ error?: string; blockedReason?: string; code?: string }>;
      const blocked = ax.response?.status === 409 || ax.response?.data?.code === 'CONNECTOR_IN_USE';
      appAlert({
        variant: blocked ? 'warning' : 'danger',
        title: blocked ? 'Connector is still in use' : 'Could not remove connector',
        description: blocked
          ? ax.response?.data?.blockedReason ||
            ax.response?.data?.error ||
            'Disconnect workspace mailboxes and remove connector documents first.'
          : quotaErrorMessage(err, 'Connector deletion failed.'),
      });
    },
  });

  const handleDeleteConnector = async (connector: Connector) => {
    setDeletingId(connector._id);
    try {
      const impact = await fetchConnectorDeletionImpact(connector._id, orgId || undefined);

      if (!impact.canDelete) {
        await appAlert({
          variant: 'warning',
          title: 'Cannot remove connector yet',
          description: (
            <ConnectorDeletionImpactBody
              impact={impact}
              onOpenDocuments={() =>
                navigate(
                  `/documents?connectors=1&connectorId=${encodeURIComponent(connector._id)}`
                )
              }
            />
          ),
          confirmLabel: 'Understood',
        });
        setDeletingId(null);
        return;
      }

      const ok = await appConfirm({
        variant: 'danger',
        title: 'Remove connector?',
        description: (
          <>
            <span className="font-semibold text-foreground">{connector.name}</span> has no linked
            mailboxes or ingested documents. Removing it frees one connector slot on your plan.
          </>
        ),
        confirmLabel: 'Remove connector',
        cancelLabel: 'Keep',
      });
      if (!ok) {
        setDeletingId(null);
        return;
      }
      deleteMutation.mutate(connector._id);
    } catch (err: unknown) {
      setDeletingId(null);
      appAlert({
        variant: 'danger',
        title: 'Could not check connector usage',
        description: quotaErrorMessage(err, 'Failed to verify whether this connector can be removed.'),
      });
    }
  };

  const closeModal = () => {
    createMutation.reset();
    updateMutation.reset();
    setEditingConnector(null);
    setIsModalOpen(false);
  };

  const openModal = () => {
    if (connectorBlocked) {
      appAlert({
        variant: 'warning',
        title: 'Connector limit reached',
        description: capMessage('connectors'),
      });
      return;
    }
    setEditingConnector(null);
    setNewType('EMAIL');
    setEmailProvider('gmail');
    setSftpAuthType('password');
    setSftpIngestionMode('new-only');
    setSharepointIngestionMode('new-only');
    setShowAdvancedSharepoint(false);
    setShowSharepointAzureSetup(true);
    createMutation.reset();
    updateMutation.reset();
    setModalSessionKey((key) => key + 1);
    setIsModalOpen(true);
  };

  const openEditModal = (connector: Connector) => {
    setEditingConnector(connector);
    setNewType(connector.type as ConnectorType);
    setShowAdvancedSharepoint(
      connector.type === 'SHAREPOINT' &&
        connector.config?.authMode !== 'managed' &&
        connector.config?.authMode !== 'alonix_oauth' &&
        connector.config?.authMode !== 'delegated'
    );
    if (connector.type === 'EMAIL') {
      const provider = connector.config?.provider as EmailProvider | undefined;
      setEmailProvider(provider && provider in EMAIL_PROVIDER_PRESETS ? provider : 'custom');
    }
    if (connector.type === 'SFTP') {
      setSftpAuthType(
        connector.config?.authType === 'privateKey' ? 'privateKey' : 'password'
      );
    }
    createMutation.reset();
    updateMutation.reset();
    setModalSessionKey((key) => key + 1);
    setIsModalOpen(true);
  };

  const startSharepointOAuth = (adminApproved = false) => {
    if (connectorBlocked) {
      appAlert({
        variant: 'warning',
        title: 'Connector limit reached',
        description: capMessage('connectors'),
      });
      return;
    }
    const startUrl = getSharepointOAuthStartUrl(orgId || undefined);
    // Default: sign in with your own Microsoft account (like Outlook). `mode=app` = admin-approved app access.
    window.location.href = adminApproved ? `${startUrl}?mode=app` : startUrl;
  };

  const isManagedSharepoint = (c: Connector) =>
    c.config?.authMode === 'managed' ||
    c.config?.authMode === 'alonix_oauth' ||
    c.config?.authMode === 'delegated';

  const toggleAutoIngest = async (connector: Connector) => {
    const newVal = connector.config?.autoIngest === false ? true : false;
    setTogglingId(connector._id);
    try {
      await updateConnector(connector._id, { autoIngest: newVal });
      invalidateConnectorState();
    } finally {
      setTogglingId(null);
    }
  };

  const togglePauseResume = async (connector: Connector) => {
    if (connector.status === 'ERROR') {
      void appAlert({
        variant: 'warning',
        title: 'Connector in error',
        description: 'Fix the connection before pausing or resuming this connector.',
      });
      return;
    }
    setPausingId(connector._id);
    try {
      if (connector.status === 'PAUSED') {
        await resumeConnector(connector._id, orgId || undefined);
      } else {
        await pauseConnector(connector._id, orgId || undefined);
      }
      invalidateConnectorState();
    } catch (err: unknown) {
      const ax = err as AxiosError<{ error?: string; message?: string }>;
      void appAlert({
        variant: 'danger',
        title: connector.status === 'PAUSED' ? 'Resume failed' : 'Pause failed',
        description:
          ax.response?.data?.error ||
          ax.response?.data?.message ||
          ax.message ||
          'Could not update connector status.',
      });
    } finally {
      setPausingId(null);
    }
  };

  // ── Form submit ───────────────────────────────────────────────────────────
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const name = String(formData.get('name') || '').trim();

    if (editingConnector) {
      const updates: UpdateOrgConnectorPayload = { name };

      if (editingConnector.type === 'EMAIL') {
        const preset = EMAIL_PROVIDER_PRESETS[emailProvider];
        const emailConfig = buildEmailConnectorConfig(emailProvider, {
          imapHost: String(formData.get('imapHost') || preset.imapHost),
          imapPort: String(formData.get('imapPort') || String(preset.imapPort)),
        });
        Object.assign(updates, emailConfig);
      } else if (editingConnector.type === 'SHAREPOINT') {
        updates.siteUrl = String(formData.get('siteUrl') || '').trim();
        updates.libraryName = String(formData.get('libraryName') || '').trim();
        if (!isManagedSharepoint(editingConnector)) {
          updates.tenantId = String(formData.get('tenantId') || '').trim();
          updates.clientId = String(formData.get('clientId') || '').trim();
          const secret = String(formData.get('clientSecret') || '').trim();
          if (secret) updates.clientSecret = secret;
        }
      } else if (editingConnector.type === 'SFTP') {
        updates.host = String(formData.get('host') || '').trim();
        updates.port = parseInt(String(formData.get('port') || '22'), 10);
        updates.username = String(formData.get('username') || '').trim();
        updates.remotePath = String(formData.get('remotePath') || '/').trim();
        updates.authType = sftpAuthType;
        const password = String(formData.get('password') || '').trim();
        const privateKey = String(formData.get('privateKey') || '').trim();
        if (password) updates.password = password;
        if (privateKey) updates.privateKey = privateKey;
      }

      updateMutation.mutate({ id: editingConnector._id, payload: updates });
      return;
    }

    let config: Record<string, unknown> = {};

    if (newType === 'EMAIL') {
      const preset = EMAIL_PROVIDER_PRESETS[emailProvider];
      config = buildEmailConnectorConfig(emailProvider, {
        imapHost: String(formData.get('imapHost') || preset.imapHost),
        imapPort: String(formData.get('imapPort') || String(preset.imapPort)),
      });
    } else if (newType === 'SHAREPOINT') {
      config = {
        tenantId: formData.get('tenantId'), clientId: formData.get('clientId'),
        clientSecret: formData.get('clientSecret'), siteUrl: formData.get('siteUrl'),
        libraryName: formData.get('libraryName') || undefined,
        autoIngest: true,
      };
    } else if (newType === 'SFTP') {
      config = {
        host: formData.get('host'), port: parseInt(formData.get('port') as string || '22', 10),
        username: formData.get('username'), authType: sftpAuthType,
        remotePath: formData.get('remotePath') || '/',
        recursive: true, autoIngest: true,
        ...(sftpAuthType === 'password'
          ? { password: formData.get('password') }
          : { privateKey: formData.get('privateKey') }),
      };
    }

    createMutation.mutate({
      name,
      type: newType,
      config,
      ...(newType === 'SFTP' ? { ingestHistoric: sftpIngestionMode === 'historic' } : {}),
      ...(newType === 'SHAREPOINT' ? { ingestHistoric: sharepointIngestionMode === 'historic' } : {}),
    });
  };

  // ── Helpers ───────────────────────────────────────────────────────────────
  const getIcon = (type: string) => {
    switch (type) {
      case 'EMAIL':      return <Mail className="h-5 w-5 text-info" />;
      case 'SHAREPOINT': return <FolderOpen className="h-5 w-5 text-emerald-500" />;
      case 'SFTP':       return <Server className="h-5 w-5 text-amber-400" />;
      default:           return <Webhook className="h-5 w-5 text-foreground" />;
    }
  };

  const getConnectorSubtitle = (c: Connector) => {
    if (c.type === 'EMAIL') {
      const host = c.config?.imapHost as string;
      const provider = c.config?.provider as string;
      if (host) return host;
      if (provider) return EMAIL_PROVIDER_PRESETS[provider as EmailProvider]?.label ?? provider;
      return 'Email connector';
    }
    if (c.type === 'SHAREPOINT') return c.config?.siteUrl as string;
    if (c.type === 'SFTP')       return `${c.config?.username}@${c.config?.host}:${c.config?.remotePath}`;
    return 'API Mode';
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <section className="relative mb-6 min-w-0 w-full overflow-hidden rounded-3xl border border-border/20 bg-surface-lowest shadow-xl dark:border-border/10 dark:bg-surface-highest/5">
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-info via-violet to-primary" />

      <div className="min-w-0 p-6 sm:p-8">
        {/* Header */}
        <div className="mb-8 flex flex-col gap-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-xl font-black tracking-tight text-foreground">
              <Webhook className="h-5 w-5 shrink-0 text-primary" />
              Ingestion Connectors
            </h2>
            <p className="mt-1 text-sm font-medium text-muted-foreground">
              Configure dynamic pipelines to ingest documents from Email, SharePoint, SFTP, or Webhooks.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <button
            id="add-connector-btn"
            type="button"
            onClick={openModal}
            disabled={connectorBlocked}
            title={connectorBlocked ? capMessage('connectors') : undefined}
            className="flex items-center justify-center gap-2 rounded-full bg-primary/10 px-4 py-2 text-sm font-bold text-primary transition-all hover:bg-primary/20 hover:scale-[1.02] disabled:opacity-50 disabled:pointer-events-none"
          >
            <Plus className="h-4 w-4" />
            Add Connector
          </button>
          </div>
        </div>

        {/* Connector list */}
        {connectorsLoadError ? (
          <div className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <p>
              {(connectorsError as AxiosError<{ error?: string; message?: string }>)?.response?.data
                ?.error ||
                (connectorsError as AxiosError<{ error?: string; message?: string }>)?.response?.data
                  ?.message ||
                (connectorsError as Error)?.message ||
                'Failed to load connectors.'}
            </p>
            <button
              type="button"
              onClick={() => void refetchConnectors()}
              className="mt-2 text-xs font-semibold underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        ) : null}
        {isLoading ? (
          <div className="flex justify-center p-10">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground/50" />
          </div>
        ) : connectors.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 rounded-2xl border border-dashed border-border/40 bg-surface-highest/5 text-center">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center text-primary mb-3">
              <Webhook className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-bold text-foreground">No Connectors Active</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-[250px]">
              Your pipeline currently relies only on manual web uploads.
            </p>
            <button
              type="button"
              onClick={openModal}
              disabled={connectorBlocked}
              title={connectorBlocked ? capMessage('connectors') : undefined}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary/10 px-4 py-2 text-xs font-bold text-primary transition-all hover:bg-primary/20 disabled:opacity-50 disabled:pointer-events-none"
            >
              <Plus className="h-3.5 w-3.5" />
              Add your first connector
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {connectors.map((c) => (
              <div
                key={c._id}
                className="group relative flex min-w-0 w-full items-start gap-3 rounded-2xl border border-border/10 bg-surface-highest/10 p-4 transition-all hover:border-primary/20 hover:bg-surface-highest/20 sm:gap-4 sm:p-5"
              >
                <div className="shrink-0 rounded-xl border border-border/10 bg-background p-2.5 shadow-sm">
                  {getIcon(c.type)}
                </div>
                <div className="min-w-0 flex-1 overflow-hidden pt-0.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h3 className="min-w-0 flex-1 truncate font-bold text-foreground">{c.name}</h3>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {/* Type badge */}
                      <span className="rounded-full bg-surface-highest/30 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                        {c.type}
                      </span>
                      {/* Status badge */}
                      <span className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider',
                        c.status === 'ACTIVE'
                          ? 'bg-success/10 text-success'
                          : c.status === 'PAUSED'
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            : 'bg-destructive/10 text-destructive'
                      )}>
                        {c.status}
                      </span>
                    </div>
                  </div>
                  <p
                    className="mt-1 truncate text-xs text-muted-foreground"
                    title={String(getConnectorSubtitle(c) || '')}
                  >
                    {getConnectorSubtitle(c)}
                  </p>

                  {/* SharePoint last sync badge */}
                  {c.type === 'SHAREPOINT' && (
                    <div className="flex items-center gap-2 mt-2">
                      {(c.config?.lastSyncAt) ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-success bg-success/10 px-2 py-0.5 rounded-full">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          Last synced {new Date(c.config.lastSyncAt as string).toLocaleString()}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded-full">
                          <Clock className="h-2.5 w-2.5" />
                          Awaiting first poll…
                        </span>
                      )}
                    </div>
                  )}

                  {/* EMAIL: show provider / IMAP host badge */}
                  {c.type === 'EMAIL' && (
                    <div className="flex items-center gap-2 mt-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-info bg-info/10 px-2 py-0.5 rounded-full">
                        <Mail className="h-2.5 w-2.5" />
                        {c.config?.provider
                          ? EMAIL_PROVIDER_PRESETS[c.config.provider as EmailProvider]?.label ?? String(c.config.provider)
                          : 'IMAP'}
                      </span>
                    </div>
                  )}
                  {/* Auto-ingest toggle for SFTP / SharePoint */}
                  {(c.type === 'SFTP' || c.type === 'SHAREPOINT') && (
                    <div className="flex items-center gap-2 mt-2">
                      <button
                        id={`toggle-autoingest-${c._id}`}
                        onClick={() => toggleAutoIngest(c)}
                        disabled={togglingId === c._id}
                        className="inline-flex items-center gap-1.5 text-[10px] font-semibold transition-colors"
                      >
                        {togglingId === c._id
                          ? <Loader2 className="h-3 w-3 animate-spin" />
                          : c.config?.autoIngest === false
                            ? <><ToggleLeft className="h-3.5 w-3.5 text-muted-foreground" /><span className="text-muted-foreground">Auto-ingest off</span></>
                            : <><ToggleRight className="h-3.5 w-3.5 text-success" /><span className="text-success">Auto-ingest on</span></>}
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-center gap-1 sm:flex-row">
                  {(c.status === 'ACTIVE' || c.status === 'PAUSED') && (
                    <button
                      id={`pause-resume-connector-${c._id}`}
                      type="button"
                      disabled={pausingId === c._id}
                      onClick={() => void togglePauseResume(c)}
                      title={c.status === 'PAUSED' ? 'Resume connector' : 'Pause connector'}
                      className="rounded-lg p-2 text-muted-foreground opacity-100 transition-opacity hover:bg-primary/10 hover:text-primary disabled:opacity-30 sm:opacity-0 sm:group-hover:opacity-100"
                    >
                      {pausingId === c._id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : c.status === 'PAUSED' ? (
                        <Play className="h-4 w-4" />
                      ) : (
                        <Pause className="h-4 w-4" />
                      )}
                    </button>
                  )}
                  {(c.type === 'EMAIL' || c.type === 'SFTP') && (
                    <button
                      id={`test-connector-${c._id}`}
                      type="button"
                      disabled={testingId === c._id}
                      onClick={async () => {
                        setTestingId(c._id);
                        try {
                          const result = await testOrgConnector(c._id, {}, orgId || undefined);
                          void appAlert({
                            variant: 'success',
                            title: 'Connection OK',
                            description:
                              result.message ||
                              (isOutlookEmailConnector(c)
                                ? `Connected as ${result.emailAddress || 'your Outlook mailbox'}`
                                : isGmailEmailConnector(c)
                                  ? `Connected as ${result.emailAddress || 'your Gmail mailbox'}`
                                  : 'Connector test succeeded'),
                          });
                        } catch (err: unknown) {
                          const ax = err as AxiosError<{ error?: string; message?: string }>;
                          void appAlert({
                            variant: 'danger',
                            title: 'Connection failed',
                            description:
                              ax.response?.data?.error ||
                              ax.response?.data?.message ||
                              ax.message ||
                              (isOutlookEmailConnector(c)
                                ? 'Sign in with Microsoft again for this workspace, then try again.'
                                : isGmailEmailConnector(c)
                                  ? 'Sign in with Google again for this workspace, then try again.'
                                  : 'Check your details and try again.'),
                          });
                        } finally {
                          setTestingId(null);
                        }
                      }}
                      title="Test connection"
                      className="rounded-lg p-2 text-muted-foreground opacity-100 transition-opacity hover:bg-primary/10 hover:text-primary disabled:opacity-30 sm:opacity-0 sm:group-hover:opacity-100"
                    >
                      {testingId === c._id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                    </button>
                  )}
                  <button
                    id={`edit-connector-${c._id}`}
                    onClick={() => openEditModal(c)}
                    title="Edit connector"
                    className="rounded-lg p-2 text-muted-foreground opacity-100 transition-opacity hover:bg-primary/10 hover:text-primary sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    id={`browse-connector-${c._id}`}
                    onClick={() => navigate(`/documents?connectors=1&connectorId=${encodeURIComponent(c._id)}`)}
                    title="Browse files"
                    className="rounded-lg p-2 text-muted-foreground opacity-100 transition-opacity hover:bg-primary/10 hover:text-primary sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  <button
                    id={`delete-connector-${c._id}`}
                    onClick={() => void handleDeleteConnector(c)}
                    disabled={deletingId === c._id}
                    title="Remove connector"
                    className="rounded-lg p-2 text-muted-foreground opacity-100 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 disabled:opacity-30 sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    {deletingId === c._id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Creation Modal ──────────────────────────────────────────────────── */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl border border-border/20 bg-surface-lowest shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-black mb-4 flex items-center justify-between">
              {editingConnector ? 'Edit Connector' : 'Create New Connector'}
              <button
                id="close-connector-modal"
                type="button"
                onClick={closeModal}
                className="text-muted-foreground hover:text-foreground"
              >
                ×
              </button>
            </h3>

            <form
              key={`${modalSessionKey}-${editingConnector?._id ?? 'new'}`}
              onSubmit={onSubmit}
              className="space-y-4"
            >
              {/* Connector type toggle */}
              {!editingConnector && (
              <div>
                <label className="text-xs font-bold uppercase text-muted-foreground tracking-wider">
                  Type
                </label>
                <div className="flex gap-2 mt-1 flex-wrap">
                  {(['EMAIL', 'SHAREPOINT', 'SFTP'] as const).map((t) => (
                    <button
                      type="button"
                      key={t}
                      id={`connector-type-${t.toLowerCase()}`}
                      onClick={() => {
                        setNewType(t);
                        if (t === 'SHAREPOINT') setShowAdvancedSharepoint(false);
                      }}
                      className={cn(
                        'flex-1 min-w-[80px] py-2 rounded-xl text-sm font-bold border transition-all',
                        newType === t
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-surface-highest/10 border-border/20 hover:border-border/40'
                      )}
                    >
                      {t === 'SHAREPOINT' ? 'SharePoint' : t === 'SFTP' ? 'SFTP' : t}
                    </button>
                  ))}
                </div>
              </div>
              )}

              {editingConnector && (
                <div className="rounded-xl border border-border/20 bg-surface-highest/10 px-4 py-3 text-sm">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Type</span>
                  <p className="font-semibold text-foreground mt-1">{editingConnector.type}</p>
                </div>
              )}

              {/* Display name */}
              <div>
                <label className="text-xs font-bold uppercase text-muted-foreground tracking-wider mb-1 block">
                  Display Name
                </label>
                <input
                  required
                  id="connector-name"
                  name="name"
                  defaultValue={editingConnector?.name || ''}
                  className="w-full rounded-xl border border-border/20 bg-background px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                  placeholder="e.g. HR SharePoint Library"
                />
              </div>

              {/* ── EMAIL config ──────────────────────────────────────────── */}
              {newType === 'EMAIL' && (
                <div className="space-y-3 p-4 rounded-xl bg-info/10 border border-info/20">
                  <div className="flex items-center gap-2 mb-1">
                    <Mail className="h-4 w-4 text-info" />
                    <span className="text-xs font-bold text-info">
                      {emailProvider === 'outlook'
                        ? 'OUTLOOK / MICROSOFT 365 TEMPLATE'
                        : emailProvider === 'gmail'
                          ? 'GMAIL TEMPLATE'
                          : 'IMAP SERVER TEMPLATE'}
                    </span>
                  </div>

                  <p className="text-[10px] text-muted-foreground leading-relaxed">
                    This creates a shared connector template. Group admins attach their own mailbox after creation.
                  </p>

                  {/* Provider preset */}
                  <div>
                    <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5 block">
                      Provider
                    </label>
                    <div className="flex gap-2">
                      {EMAIL_PROVIDERS_IN_UI.map((p) => (
                        <button
                          key={p}
                          type="button"
                          id={`email-provider-${p}`}
                          onClick={() => setEmailProvider(p)}
                          className={cn(
                            'flex-1 py-2 rounded-xl text-xs font-bold border transition-all',
                            emailProvider === p
                              ? 'bg-info/20 border-info text-info'
                              : 'bg-surface-highest/10 border-border/20 hover:border-border/40'
                          )}
                        >
                          {EMAIL_PROVIDER_PRESETS[p].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {emailProvider === 'outlook' ? (
                    <div className="flex items-start gap-2 rounded-lg bg-info/10 border border-info/20 p-2.5 text-[10px] text-muted-foreground">
                      <Link2 className="h-3.5 w-3.5 text-info shrink-0 mt-0.5" />
                      <span>
                        {outlookOAuthConfig?.enabled === false
                          ? 'Outlook sign-in is not available yet. Ask your Alonix admin to finish Microsoft setup, then try again.'
                          : 'Workspace admins connect a mailbox with Sign in with Microsoft — no password needed.'}
                      </span>
                    </div>
                  ) : emailProvider === 'gmail' ? (
                    <div className="flex items-start gap-2 rounded-lg bg-info/10 border border-info/20 p-2.5 text-[10px] text-muted-foreground">
                      <Link2 className="h-3.5 w-3.5 text-info shrink-0 mt-0.5" />
                      <span>
                        {gmailOAuthConfig?.enabled === false
                          ? 'Gmail sign-in is not available yet. Ask your Alonix admin to finish Google setup, then try again.'
                          : 'Workspace admins connect a mailbox with Sign in with Google — no password needed.'}
                      </span>
                    </div>
                  ) : (
                    <>
                      {/* IMAP host (required) */}
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          IMAP Host <span className="normal-case font-normal">(required)</span>
                        </label>
                        <input
                          required
                          id="connector-imap-host"
                          name="imapHost"
                          type="text"
                          key={emailProvider}
                          defaultValue={
                            editingConnector?.type === 'EMAIL'
                              ? String(editingConnector.config?.imapHost || EMAIL_PROVIDER_PRESETS[emailProvider].imapHost)
                              : EMAIL_PROVIDER_PRESETS[emailProvider].imapHost
                          }
                          placeholder="e.g. mail.company.com"
                          className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm font-mono"
                        />
                      </div>

                      {/* IMAP port */}
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          IMAP Port
                        </label>
                        <div className="relative">
                          <input
                            id="connector-imap-port"
                            name="imapPort"
                            type="number"
                            min={1}
                            max={65535}
                            key={`port-${emailProvider}`}
                            defaultValue={
                              editingConnector?.type === 'EMAIL'
                                ? String(editingConnector.config?.imapPort || EMAIL_PROVIDER_PRESETS[emailProvider].imapPort)
                                : EMAIL_PROVIDER_PRESETS[emailProvider].imapPort
                            }
                            placeholder="993"
                            className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm pr-10"
                          />
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/40 pointer-events-none" />
                        </div>
                      </div>

                      <div className="flex items-start gap-2 rounded-lg bg-info/10 border border-info/20 p-2.5 text-[10px] text-muted-foreground">
                        <Clock className="h-3.5 w-3.5 text-info shrink-0 mt-0.5" />
                        <span>
                          Each group admin adds their own mailbox email &amp; app password via their group settings.
                          One mailbox per group is supported.
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* ── SHAREPOINT config ─────────────────────────────────────── */}
              {newType === 'SHAREPOINT' && (
                <div className="space-y-3 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                  <div className="flex items-center gap-2 mb-2">
                    <FolderOpen className="h-4 w-4 text-emerald-500" />
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      MICROSOFT SHAREPOINT
                    </span>
                  </div>

                  {editingConnector && isManagedSharepoint(editingConnector) ? (
                    <>
                      <p className="text-[10px] text-muted-foreground">
                        Connected via Microsoft 365. Update site URL or library below; credentials are managed by Alonix.
                      </p>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          SharePoint Site URL
                        </label>
                        <input
                          required
                          id="connector-site-url"
                          name="siteUrl"
                          type="url"
                          defaultValue={String(editingConnector.config?.siteUrl || '')}
                          className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          Library / Folder Name <span className="font-normal">(optional)</span>
                        </label>
                        <input
                          id="connector-library-name"
                          name="libraryName"
                          defaultValue={String(editingConnector.config?.libraryName || '')}
                          placeholder="Documents (leave blank for root)"
                          className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm"
                        />
                      </div>
                    </>
                  ) : !editingConnector && !showAdvancedSharepoint ? (
                    <>
                      {(showSharepointAzureSetup || !sharepointOAuthConfig?.enabled) && (
                        <SharePointConnectorSetup
                          fallbackRedirectUri={sharepointOAuthConfig?.redirectUri}
                          showCancel={Boolean(sharepointOAuthConfig?.enabled)}
                          onCancel={() => setShowSharepointAzureSetup(false)}
                          onSaved={() => setShowSharepointAzureSetup(false)}
                        />
                      )}

                      {sharepointOAuthConfig?.enabled && !showSharepointAzureSetup ? (
                        <>
                          <p className="text-xs text-muted-foreground">
                            Sign in with your Microsoft work account to pick a SharePoint site. The connector
                            reads the files your account can access.
                          </p>
                          <button
                            type="button"
                            onClick={() => startSharepointOAuth()}
                            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-4 py-3 text-sm font-bold text-emerald-600 dark:text-emerald-400 transition-all hover:bg-emerald-500/25"
                          >
                            <Link2 className="h-4 w-4" />
                            Connect with Microsoft
                          </button>
                          <button
                            type="button"
                            onClick={() => startSharepointOAuth(true)}
                            className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                          >
                            Use admin-approved app access instead →
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowSharepointAzureSetup(true)}
                            className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                          >
                            Update Azure app credentials →
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowAdvancedSharepoint(true)}
                            className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                          >
                            Advanced: per-connector Azure app →
                          </button>
                        </>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {!editingConnector && sharepointOAuthConfig?.enabled && (
                        <button
                          type="button"
                          onClick={() => setShowAdvancedSharepoint(false)}
                          className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400"
                        >
                          ← Back to Connect with Microsoft
                        </button>
                      )}
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          Azure Tenant ID
                        </label>
                        <input
                          required={!editingConnector}
                          id="connector-tenant-id"
                          name="tenantId"
                          defaultValue={editingConnector?.type === 'SHAREPOINT' ? String(editingConnector.config?.tenantId || '') : ''}
                          placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                          className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          App (Client) ID
                        </label>
                        <input
                          required={!editingConnector}
                          id="connector-client-id"
                          name="clientId"
                          defaultValue={editingConnector?.type === 'SHAREPOINT' ? String(editingConnector.config?.clientId || '') : ''}
                          placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                          className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          Client Secret {editingConnector ? <span className="font-normal">(leave blank to keep current)</span> : null}
                        </label>
                        <input
                          required={!editingConnector}
                          id="connector-client-secret"
                          name="clientSecret"
                          type="password"
                          placeholder={editingConnector ? 'Enter new secret value to rotate' : 'Client secret value'}
                          className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          SharePoint Site URL
                        </label>
                        <input
                          required={!editingConnector}
                          id="connector-site-url"
                          name="siteUrl"
                          type="url"
                          defaultValue={editingConnector?.type === 'SHAREPOINT' ? String(editingConnector.config?.siteUrl || '') : ''}
                          placeholder="https://contoso.sharepoint.com/sites/MySite"
                          className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                          Library / Folder Name <span className="font-normal">(optional)</span>
                        </label>
                        <input
                          id="connector-library-name"
                          name="libraryName"
                          defaultValue={editingConnector?.type === 'SHAREPOINT' ? String(editingConnector.config?.libraryName || '') : ''}
                          placeholder="Documents (leave blank for root)"
                          className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm"
                        />
                      </div>
                      {!editingConnector && (
                        <div>
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                            Ingestion scope
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              id="sharepoint-ingestion-new-only"
                              onClick={() => setSharepointIngestionMode('new-only')}
                              className={cn(
                                'flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all',
                                sharepointIngestionMode === 'new-only'
                                  ? 'border-emerald-500/40 bg-emerald-500/8 ring-1 ring-emerald-500/25'
                                  : 'border-border/20 bg-surface-highest/10 hover:border-border/40'
                              )}
                            >
                              <div className="flex items-center gap-2">
                                <Zap className={cn('h-3 w-3', sharepointIngestionMode === 'new-only' ? 'text-emerald-500' : 'text-muted-foreground')} />
                                <span className={cn('text-[10px] font-bold', sharepointIngestionMode === 'new-only' ? 'text-emerald-500' : 'text-foreground')}>
                                  New only
                                </span>
                              </div>
                              <p className="text-[9px] text-muted-foreground leading-relaxed">Only files added after setup.</p>
                            </button>
                            <button
                              type="button"
                              id="sharepoint-ingestion-historic"
                              onClick={() => setSharepointIngestionMode('historic')}
                              className={cn(
                                'flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all',
                                sharepointIngestionMode === 'historic'
                                  ? 'border-violet/40 bg-violet/8 ring-1 ring-violet/25'
                                  : 'border-border/20 bg-surface-highest/10 hover:border-border/40'
                              )}
                            >
                              <div className="flex items-center gap-2">
                                <History className={cn('h-3 w-3', sharepointIngestionMode === 'historic' ? 'text-violet' : 'text-muted-foreground')} />
                                <span className={cn('text-[10px] font-bold', sharepointIngestionMode === 'historic' ? 'text-violet' : 'text-foreground')}>
                                  + Existing files
                                </span>
                              </div>
                              <p className="text-[9px] text-muted-foreground leading-relaxed">Backfill files already in the library.</p>
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="flex items-start gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-2.5 text-[10px] text-muted-foreground">
                        <Clock className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>
                          Advanced setup: use the Azure secret <strong className="text-foreground">Value</strong>, not the Secret ID. Auto-sync runs every 1 hour.
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )}


              {/* ── SFTP config ─────────────────────────────────────────── */}
              {newType === 'SFTP' && (
                <div className="space-y-3 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20">
                  <div className="flex items-center gap-2 mb-2">
                    <Server className="h-4 w-4 text-amber-400" />
                    <span className="text-xs font-bold text-amber-500">SFTP SERVER CONFIGURATION</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">Host</label>
                      <input required={!editingConnector} id="connector-sftp-host" name="host" placeholder="files.company.com"
                        defaultValue={editingConnector?.type === 'SFTP' ? String(editingConnector.config?.host || '') : ''}
                        className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">Port</label>
                      <input id="connector-sftp-port" name="port" defaultValue={editingConnector?.type === 'SFTP' ? String(editingConnector.config?.port || '22') : '22'} type="number"
                        className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm" />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">Username</label>
                    <input required={!editingConnector} id="connector-sftp-username" name="username" placeholder="sftpuser"
                      defaultValue={editingConnector?.type === 'SFTP' ? String(editingConnector.config?.username || '') : ''}
                      className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">Remote Path</label>
                    <input required={!editingConnector} id="connector-sftp-path" name="remotePath" placeholder="/invoices/inbox"
                      defaultValue={editingConnector?.type === 'SFTP' ? String(editingConnector.config?.remotePath || '/') : ''}
                      className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm font-mono" />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">Authentication</label>
                    <div className="flex gap-2">
                      {(['password', 'privateKey'] as const).map((t) => (
                        <button key={t} type="button" id={`sftp-auth-${t}`}
                          onClick={() => setSftpAuthType(t)}
                          className={cn(
                            'flex-1 py-2 rounded-xl text-xs font-bold border transition-all',
                            sftpAuthType === t
                              ? 'bg-amber-500/20 border-amber-500 text-amber-400'
                              : 'bg-surface-highest/10 border-border/20 hover:border-border/40'
                          )}
                        >
                          {t === 'password' ? '🔑 Password' : '🗝 SSH Key'}
                        </button>
                      ))}
                    </div>
                  </div>
                  {sftpAuthType === 'password' ? (
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                        Password {editingConnector ? <span className="font-normal">(leave blank to keep current)</span> : null}
                      </label>
                      <input required={!editingConnector} id="connector-sftp-password" name="password" type="password" placeholder="••••••••"
                        className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-sm" />
                    </div>
                  ) : (
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                        SSH Private Key (PEM) {editingConnector ? <span className="font-normal">(leave blank to keep current)</span> : null}
                      </label>
                      <textarea required={!editingConnector} id="connector-sftp-privatekey" name="privateKey" rows={5}
                        placeholder={"-----BEGIN OPENSSH PRIVATE KEY-----\n...\n-----END OPENSSH PRIVATE KEY-----"}
                        className="w-full rounded-lg border border-border/20 bg-background px-3 py-2 text-xs font-mono resize-none" />
                    </div>
                  )}
                  {!editingConnector && (
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                        Ingestion scope
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          id="sftp-ingestion-new-only"
                          onClick={() => setSftpIngestionMode('new-only')}
                          className={cn(
                            'flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all',
                            sftpIngestionMode === 'new-only'
                              ? 'border-amber-500/40 bg-amber-500/8 ring-1 ring-amber-500/25'
                              : 'border-border/20 bg-surface-highest/10 hover:border-border/40'
                          )}
                        >
                          <div className="flex items-center gap-2">
                            <Zap className={cn('h-3 w-3', sftpIngestionMode === 'new-only' ? 'text-amber-400' : 'text-muted-foreground')} />
                            <span className={cn('text-[10px] font-bold', sftpIngestionMode === 'new-only' ? 'text-amber-400' : 'text-foreground')}>
                              New only
                            </span>
                          </div>
                          <p className="text-[9px] text-muted-foreground leading-relaxed">Only files added after setup.</p>
                        </button>
                        <button
                          type="button"
                          id="sftp-ingestion-historic"
                          onClick={() => setSftpIngestionMode('historic')}
                          className={cn(
                            'flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all',
                            sftpIngestionMode === 'historic'
                              ? 'border-violet/40 bg-violet/8 ring-1 ring-violet/25'
                              : 'border-border/20 bg-surface-highest/10 hover:border-border/40'
                          )}
                        >
                          <div className="flex items-center gap-2">
                            <History className={cn('h-3 w-3', sftpIngestionMode === 'historic' ? 'text-violet' : 'text-muted-foreground')} />
                            <span className={cn('text-[10px] font-bold', sftpIngestionMode === 'historic' ? 'text-violet' : 'text-foreground')}>
                              + Existing files
                            </span>
                          </div>
                          <p className="text-[9px] text-muted-foreground leading-relaxed">Backfill files already on the server.</p>
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-500/20 p-2.5 text-[10px] text-muted-foreground">
                    <Clock className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      All credentials are encrypted at rest. Auto-sync runs every 1 hour. Files are never deleted from your server after ingestion.
                    </span>
                  </div>
                </div>
              )}

              {!(
                !editingConnector &&
                newType === 'SHAREPOINT' &&
                sharepointOAuthConfig?.enabled &&
                !showAdvancedSharepoint
              ) && (
                <button
                  id="save-connector-btn"
                  type="submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                  className="w-full mt-4 flex justify-center py-3 rounded-xl bg-foreground text-background font-black uppercase tracking-wider text-xs hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {(createMutation.isPending || updateMutation.isPending)
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : editingConnector ? 'Save Changes' : 'Save Connection'}
                </button>
              )}

              {(createMutation.isError || updateMutation.isError) && (
                <p className="text-xs text-destructive text-center mt-1">
                  {editingConnector ? 'Failed to update connector. Please try again.' : 'Failed to save connector. Please try again.'}
                </p>
              )}
            </form>
          </div>
        </div>
      )}

      {oauthSessionId && (
        <SharePointOAuthSitePicker
          sessionId={oauthSessionId}
          orgId={orgId || undefined}
          onClose={() => setOauthSessionId(null)}
          onSuccess={() => {
            setOauthSessionId(null);
            invalidateConnectorState();
            appAlert({
              variant: 'success',
              title: 'SharePoint connected',
              description: 'Your connector is active and will sync on the next poll.',
            });
          }}
        />
      )}
    </section>
  );
};
