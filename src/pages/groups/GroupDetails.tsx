import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Navigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Users,
  FileText,
  Activity,
  Settings,
  ArrowLeft,
  Plus,
  Search,
  Shield,
  TrendingUp,
  Trash2,
  AlertCircle,
  Loader2,
  BarChart3,
} from 'lucide-react';
import { useGroupDetail, useGroupHealth } from '../../hooks/queries/admin';
import { adminService } from '../../services/adminService';
import { useUsers, userService } from '../../services/userService';
import { getDocumentAccessUrl } from '../../services/documentApi';
import { HealthBadge } from '../../components/ui/GroupCard';
import { Loader } from '../../components/ui/Loader';
import { useAlert } from '../../components/alert';
import { InviteUsersToGroupModal } from './modals/InviteUsersToGroupModal';
import { useRbac } from '../../hooks/useRbac';
import { useAuthStore } from '../../stores/authStore';
import {
  DOCUMENT_SENSITIVITY_LEVELS,
  DOCUMENT_SENSITIVITY_LABELS,
  sensitivityLevelIndex,
} from '../../constants/documentSensitivity';
import {
  PII_POLICY_LABELS,
  PII_POLICY_DESCRIPTIONS,
  type PiiHandlingPolicy,
} from '../../constants/piiHandlingPolicy';
import { DocumentSensitivityBadge } from '../documents/DocumentSensitivityBadge';
import { GroupEmailMailboxPanel } from '../../components/groups/GroupEmailMailboxPanel';

function getNameInitials(name?: string) {
  const clean = String(name ?? '').trim();
  if (!clean) return '—';
  const parts = clean.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return `${first}${last}`.toUpperCase() || '—';
}

export const GroupDetails: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { orgRole, accessibleGroupIds, isGroupAdminFor } = useRbac();
  const isCompanyAdmin = orgRole === 'COMPANY_ADMIN';
  const [activeTab, setActiveTab] = useState<'overview' | 'members' | 'documents' | 'activity' | 'settings'>('overview');
  const [searchTerm, setSearchTerm] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [openDocBusyId, setOpenDocBusyId] = useState<string | null>(null);
  const [policyDraft, setPolicyDraft] = useState<string[]>([]);
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const { alert: appAlert, confirm } = useAlert();
  const authUser = useAuthStore((s) => s.user);

  const { data: group, isLoading, isError, error, failureReason } = useGroupDetail(id || '');
  const { data: groups = [] } = useGroupHealth();
  const { data: allUsers = [] } = useUsers();
  const queryClient = useQueryClient();

  const groupMissing =
    isError &&
    ((error as { status?: number; code?: string } | null)?.status === 404 ||
      (error as { code?: string } | null)?.code === 'GROUP_NOT_FOUND' ||
      (failureReason as { status?: number } | null)?.status === 404);

  const resendInviteMutation = useMutation({
    mutationFn: async (inviteId: string) => {
      if (!id) return;
      await userService.resendGroupInvite(id, inviteId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-detail', id] });
      void appAlert({
        title: 'Invite resent',
        description: 'A fresh invitation link has been sent to the user email.',
        variant: 'success',
      });
    },
    onError: (err: unknown) => {
      const ax = err as { response?: { data?: { message?: string } } };
      void appAlert({
        title: 'Resend failed',
        description: ax.response?.data?.message || 'Could not resend invite',
        variant: 'danger',
      });
    },
  });

  const updateMemberRoleMutation = useMutation({
    mutationFn: async (payload: {
      userEmail: string;
      role: 'GROUP_ADMIN' | 'SEARCH_USER';
      maxDocumentSensitivity?: string;
    }) => {
      if (!id) return;
      const body: { role: 'GROUP_ADMIN' | 'SEARCH_USER'; maxDocumentSensitivity?: string } = {
        role: payload.role,
      };
      if (payload.role === 'SEARCH_USER' && payload.maxDocumentSensitivity) {
        body.maxDocumentSensitivity = payload.maxDocumentSensitivity;
      }
      await userService.updateGroupMemberRole(id, payload.userEmail, body);
    },
    onSuccess: (_, payload) => {
      queryClient.invalidateQueries({ queryKey: ['group-detail', id] });
      void appAlert({
        title: 'Member role updated',
        description:
          payload.role === 'GROUP_ADMIN'
            ? 'User can now manage members and document pipeline for this group.'
            : 'User is now a search member with view/chat access for this group.',
        variant: 'success',
      });
    },
    onError: (err: unknown) => {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      void appAlert({
        title: 'Role update failed',
        description: ax.response?.data?.message || ax.message || 'Could not update member role',
        variant: 'danger',
      });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (userEmail: string) => {
      if (!id) return;
      await userService.removeUserFromGroup(id, userEmail);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-detail', id] });
      void appAlert({
        title: 'Member removed',
        description: 'User has been removed from this group.',
        variant: 'success',
      });
    },
    onError: (err: unknown) => {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      void appAlert({
        title: 'Remove failed',
        description: ax.response?.data?.message || ax.message || 'Could not remove member',
        variant: 'danger',
      });
    },
  });

  const updateDescriptionMutation = useMutation({
    mutationFn: async (description: string) => {
      if (!id) return;
      await adminService.updateGroupDescription(id, description);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['group-health'] });
      void appAlert({
        title: 'Workspace updated',
        description: 'The workspace description has been saved.',
        variant: 'success',
      });
    },
    onError: (err: unknown) => {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      void appAlert({
        title: 'Update failed',
        description: ax.response?.data?.message || ax.message || 'Could not update this workspace',
        variant: 'danger',
      });
    },
  });

  const updateSensitivityPolicyMutation = useMutation({
    mutationFn: async (levels: string[]) => {
      if (!id) return;
      await adminService.updateGroupSensitivityPolicy(id, levels);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['group-detail', id] });
      void appAlert({
        title: 'Sensitivity policy updated',
        description: 'Workspace document tiers have been saved.',
        variant: 'success',
      });
    },
    onError: (err: unknown) => {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      void appAlert({
        title: 'Update failed',
        description: ax.response?.data?.message || ax.message || 'Could not save policy',
        variant: 'danger',
      });
    },
  });

  React.useEffect(() => {
    setDescriptionDraft(group?.description || '');
  }, [group?.id, group?.description]);

  React.useEffect(() => {
    if (!group || activeTab !== 'settings') return;
    const raw = group.enabledDocumentSensitivityLevels;
    if (raw?.length) setPolicyDraft([...raw]);
    else setPolicyDraft([...DOCUMENT_SENSITIVITY_LEVELS]);
  }, [group, activeTab]);

  /** Must run every render — do not place after conditional returns (Rules of Hooks). */
  useEffect(() => {
    if (!group) return;
    const cm = isCompanyAdmin || isGroupAdminFor(String(group.id));
    if (!cm && activeTab === 'settings') setActiveTab('overview');
  }, [group, activeTab, isCompanyAdmin, isGroupAdminFor]);

  if (isLoading) return <Loader variant="section" label="Loading cluster" />;

  if (groupMissing || (!group && isError)) {
    return <Navigate to="/groups" replace />;
  }

  if (!group) {
    return (
      <div className="flex flex-col items-start gap-3 p-6">
        <p className="text-muted-foreground">Group not found. It may have been deleted.</p>
        <button
          type="button"
          onClick={() => navigate('/groups', { replace: true })}
          className="text-sm font-semibold text-primary underline-offset-2 hover:underline"
        >
          Back to groups
        </button>
      </div>
    );
  }

  const inDirectory =
    id &&
    (isCompanyAdmin ||
      accessibleGroupIds.map(String).includes(String(id)));
  if (!inDirectory) return <Navigate to="/forbidden" replace />;

  const canManage = isCompanyAdmin || isGroupAdminFor(String(group.id));

  const handlePromoteToAdmin = async (member: { email: string; name: string }) => {
    if (!member.email) return;
    await updateMemberRoleMutation.mutateAsync({
      userEmail: member.email,
      role: 'GROUP_ADMIN',
    });
  };

  const handleSetSearchMember = async (member: { email: string; name: string }) => {
    if (!member.email) return;
    await updateMemberRoleMutation.mutateAsync({
      userEmail: member.email,
      role: 'SEARCH_USER',
      maxDocumentSensitivity: 'INTERNAL_USE',
    });
  };

  const handleDocSensitivityChange = async (
    member: { email: string; maxDocumentSensitivity?: string },
    level: string
  ) => {
    if (!member.email || level === (member.maxDocumentSensitivity || 'INTERNAL_USE')) return;
    await updateMemberRoleMutation.mutateAsync({
      userEmail: member.email,
      role: 'SEARCH_USER',
      maxDocumentSensitivity: level,
    });
  };

  const togglePolicyLevel = (k: string) => {
    setPolicyDraft((prev) => {
      if (prev.includes(k)) {
        const next = prev.filter((x) => x !== k);
        return next.length ? next : prev;
      }
      return [...prev, k].sort((a, b) => sensitivityLevelIndex(a) - sensitivityLevelIndex(b));
    });
  };

  const savedDescription = group.description || '';
  const descriptionDirty = descriptionDraft.trim() !== savedDescription.trim();

  const resetDescription = () => {
    setDescriptionDraft(savedDescription);
  };

  const saveDescription = async () => {
    if (!descriptionDirty) return;
    await updateDescriptionMutation.mutateAsync(descriptionDraft.trim());
  };

  const openGroupDocuments = () => {
    useAuthStore.getState().setActiveGroup(String(group.id));
    navigate('/documents');
  };

  const saveSensitivityPolicy = async () => {
    const isAll =
      policyDraft.length === DOCUMENT_SENSITIVITY_LEVELS.length &&
      DOCUMENT_SENSITIVITY_LEVELS.every((k) => policyDraft.includes(k));
    await updateSensitivityPolicyMutation.mutateAsync(isAll ? [] : policyDraft);
  };

  const handleDeleteGroup = async () => {
    if (!id || !group) return;
    setIsDeleting(true);
    try {
      const impact = await adminService.getGroupDeleteImpact(id);
      const ok = await confirm({
        title: `Permanently delete "${group.name}"?`,
        description: (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              This action is <strong className="text-destructive">irreversible</strong>. The following data will be permanently removed:
            </p>
            <ul className="list-disc pl-5 text-sm text-muted-foreground space-y-1">
              <li><strong>{impact.documents}</strong> document{impact.documents !== 1 ? 's' : ''}</li>
              <li><strong>{impact.members}</strong> member{impact.members !== 1 ? 's' : ''}</li>
              <li><strong>{impact.chatSessions}</strong> chat session{impact.chatSessions !== 1 ? 's' : ''}</li>
            </ul>
            {impact.warnings.length > 0 && (
              <div className="rounded-lg bg-warning/10 border border-warning/25 p-2.5 text-xs text-warning">
                {impact.warnings.map((w, i) => <p key={i}>{w}</p>)}
              </div>
            )}
            <p className="text-xs text-destructive/80 font-medium">
              All affected members will receive an email notification about this deletion.
            </p>
          </div>
        ),
        confirmLabel: 'Delete permanently',
        cancelLabel: 'Cancel',
        variant: 'danger',
      });
      if (!ok) {
        setIsDeleting(false);
        return;
      }
      await adminService.deleteGroup(id, group.name);
      queryClient.removeQueries({ queryKey: ['group-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['group-health'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-state'] });
      queryClient.invalidateQueries({ queryKey: ['documents'] });
      queryClient.invalidateQueries({ queryKey: ['chat-sessions'] });
      queryClient.invalidateQueries({ queryKey: ['my-chat-sessions-count'] });
      void useAuthStore.getState().syncAuthContext();
      void appAlert({
        title: 'Group deleted',
        description: `"${group.name}" and all associated data have been permanently removed. Members have been notified by email.`,
        variant: 'success',
      });
      navigate('/groups', { replace: true });
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } }; message?: string };
      void appAlert({
        title: 'Delete failed',
        description: ax.response?.data?.message || ax.message || 'Could not delete the group',
        variant: 'danger',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRemoveMember = async (member: { email: string; name: string }) => {
    if (!member.email) return;
    const ok = await confirm({
      title: 'Remove member from this group?',
      description: (
        <>
          Remove <span className="font-semibold text-foreground/95">{member.name || member.email}</span> from this
          group? They will lose access to this workspace immediately.
        </>
      ),
      confirmLabel: 'Remove',
      cancelLabel: 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;
    await removeMemberMutation.mutateAsync(member.email);
  };

  const handleOpenGroupDocument = async (doc: { id: string; name: string; type?: string }) => {
    setOpenDocBusyId(String(doc.id));
    try {
      const access = await getDocumentAccessUrl(String(doc.id), String(group.id));
      const url = String(access?.data?.url || '').trim();
      if (!url) throw new Error('Document URL is unavailable');

      const fileName = String(doc.name || 'document');
      const extLooksPdf = fileName.toLowerCase().endsWith('.pdf');
      const typeLooksPdf = String(doc.type || '').toUpperCase() === 'PDF';
      const isPdf = extLooksPdf || typeLooksPdf;
      const a = document.createElement('a');
      a.href = url;
      if (isPdf) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      } else {
        a.download = fileName;
      }
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string; error?: string } }; message?: string };
      await appAlert({
        title: 'Could not open document',
        description:
          ax.response?.data?.message ||
          ax.response?.data?.error ||
          ax.message ||
          'Unable to load this document right now.',
        variant: 'danger',
      });
    } finally {
      setOpenDocBusyId(null);
    }
  };

  const tabs = [
    { id: 'overview', label: 'Overview', icon: TrendingUp },
    { id: 'members', label: 'Members', icon: Users },
    { id: 'documents', label: 'Documents', icon: FileText },
    { id: 'activity', label: 'History', icon: Activity },
    ...(canManage ? [{ id: 'settings' as const, label: 'Settings', icon: Settings }] : []),
  ];

  return (
    <div className="w-full min-w-0 space-y-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:space-y-6 sm:pb-12">
      {/* Hero Header Section - Compact */}
      <div className="relative group/hero overflow-hidden rounded-2xl border border-border/40 dark:border-border/55 bg-gradient-to-br from-surface-highest/28 via-surface-highest/12 to-transparent backdrop-blur-xl p-6 md:p-8 shadow-xl shadow-black/5 dark:shadow-black/25">
        <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-primary/8 rounded-full blur-[100px] -z-10 group-hover/hero:bg-primary/14 transition-all duration-1000" />

        <div className="relative space-y-4">
          <button
            onClick={() => navigate('/groups')}
            className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/50 hover:text-primary transition-all group"
          >
            <ArrowLeft className="w-3 h-3 group-hover:-translate-x-1 transition-transform" />
            Back to Groups
          </button>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/12 flex items-center justify-center text-primary border border-primary/25 shadow-inner shadow-primary/10">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-3xl font-black tracking-tight font-display leading-none mb-1.5">
                    {group.name}
                  </h1>
                  <div className="flex items-center gap-2">
                    <HealthBadge status={group.status} label={group.statusLabel} />
                    <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/30 border-l border-border/10 pl-2 ml-1">
                      ID: {group.id.toString().slice(0, 8)}
                    </span>
                  </div>
                </div>
              </div>
              <p className="text-muted-foreground/60 max-w-2xl leading-relaxed text-sm font-medium">
                {group.description || 'Workspace details from your organization.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* <button className="flex items-center gap-2 px-4 py-2 rounded-xl bg-surface-highest/5 border border-border/5 hover:bg-surface-highest/10 transition-all text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                <Settings className="w-3.5 h-3.5" />
                Management
              </button> */}
              {canManage ? (
              <button
                type="button"
                onClick={() => setInviteOpen(true)}
                className="flex items-center gap-2 px-6 py-2.5 rounded-xl border border-primary/35 bg-gradient-to-r from-primary to-primary/90 text-primary-foreground hover:opacity-90 transition-all text-[10px] font-black uppercase tracking-[0.1em] shadow-lg shadow-primary/20 active:scale-[0.98]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Member
              </button>
              ) : (
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground/40 border border-border/10 rounded-xl px-4 py-2">
                  View access
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* View Switcher Tabs - Compact Sticky */}
      <div className="sticky top-2 z-30 flex items-center gap-1 p-1 bg-background/70 backdrop-blur-3xl rounded-xl border border-border/35 dark:border-border/50 w-fit mx-auto shadow-xl shadow-black/5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`
              flex items-center gap-2 px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all
              ${activeTab === tab.id
                ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/10'
                : 'text-muted-foreground/60 dark:text-muted-foreground/50 hover:bg-muted/30 hover:text-foreground'}
            `}
          >
            <tab.icon className={`w-3.5 h-3.5 ${activeTab === tab.id ? 'text-primary-foreground' : ''}`} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="px-1">
        {/* Main Intelligence View */}
        <div className="w-full space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">

          {activeTab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {/* Stats Overview Cards */}
              <div className="bg-gradient-to-br from-surface-highest/24 via-surface-highest/10 to-transparent border border-border/35 dark:border-border/50 p-5 rounded-xl space-y-3 shadow-sm shadow-black/5 dark:shadow-black/20">
                <div className="flex justify-between items-start">
                  <div className="p-2 rounded-lg bg-info/10 text-info"><FileText className="w-4 h-4" /></div>
                </div>
                <div>
                  <p className="text-2xl font-black">{group.docs}</p>
                  <p className="text-[9px] font-black text-muted-foreground/30 uppercase tracking-widest">Assets</p>
                </div>
              </div>
              <div className="bg-gradient-to-br from-surface-highest/24 via-surface-highest/10 to-transparent border border-border/35 dark:border-border/50 p-5 rounded-xl space-y-3 shadow-sm shadow-black/5 dark:shadow-black/20">
                <div className="flex justify-between items-start">
                  <div className="p-2 rounded-lg bg-warning/10 text-warning"><Users className="w-4 h-4" /></div>
                  <span className="text-[9px] font-black text-success bg-success/10 px-1.5 py-0.5 rounded-full">Active</span>
                </div>
                <div>
                  {/* Count only approved/joined members; invites are shown in the table below */}
                  <p className="text-2xl font-black">
                    {group.members.filter((m) => m.membershipState === 'joined').length}
                  </p>
                  <p className="text-[9px] font-black text-muted-foreground/30 uppercase tracking-widest">Members</p>
                </div>
              </div>
              <div className="bg-gradient-to-br from-surface-highest/24 via-surface-highest/10 to-transparent border border-border/35 dark:border-border/50 p-5 rounded-xl space-y-3 shadow-sm shadow-black/5 dark:shadow-black/20">
                <div className="flex justify-between items-start">
                  <div className="p-2 rounded-lg bg-violet/10 text-violet"><Shield className="w-4 h-4" /></div>
                  <span className="text-[9px] font-black text-violet bg-violet/10 px-1.5 py-0.5 rounded-full">Secure</span>
                </div>
                <div>
                  <p className="text-2xl font-black">{group.confidenceScore}</p>
                  <p className="text-[9px] font-black text-muted-foreground/30 uppercase tracking-widest">Confidence</p>
                </div>
              </div>

              {isCompanyAdmin && (
                <div className="md:col-span-2 lg:col-span-3 bg-gradient-to-br from-surface-highest/24 via-surface-highest/10 to-transparent border border-border/35 dark:border-border/50 p-6 rounded-xl shadow-sm shadow-black/5 dark:shadow-black/20 flex items-center justify-between">
                  <div className="space-y-1">
                    <h3 className="text-sm font-black uppercase tracking-widest text-muted-foreground/40">Workspace Analytics</h3>
                    <p className="text-[10px] text-muted-foreground/50 font-medium">
                      View detailed reports and analytics for this workspace.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/reports?groupId=${group.id}`)}
                    className="inline-flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/10 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-primary hover:bg-primary/15 transition-all"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    View workspace reports
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'members' && (
            <div className="bg-gradient-to-b from-surface-highest/24 via-surface-highest/10 to-transparent backdrop-blur-xl rounded-xl border border-border/35 dark:border-border/50 overflow-hidden shadow-lg shadow-black/5 dark:shadow-black/20">
              <div className="p-5 border-b border-border/25 dark:border-border/40 bg-gradient-to-r from-primary/12 via-primary/5 to-transparent flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <h3 className="text-base font-black">Authorized Members</h3>
                  <p className="text-[9px] text-muted-foreground/40 font-bold uppercase tracking-wider">Access Rights & Verification</p>
                </div>
                <div className="relative group min-w-[200px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/30 group-focus-within:text-primary transition-colors" />
                  <input
                    type="text"
                    placeholder="Search Members..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 bg-background/45 rounded-lg border border-border/30 dark:border-border/45 focus:border-primary/30 outline-none transition-all text-[11px] font-medium"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-border/25 dark:border-border/40 bg-muted/7 text-[9px] uppercase tracking-[0.2em] text-muted-foreground/35">
                      <th className="px-6 py-3.5 font-black">Identity</th>
                      <th className="px-6 py-3.5 font-black">Role</th>
                      <th className="px-6 py-3.5 font-black min-w-[140px]">Doc access</th>
                      <th className="px-6 py-3.5 font-black">Email</th>
                      <th className="px-6 py-3.5 font-black">Status</th>
                      <th className="px-6 py-3.5 font-black text-right">Settings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/20 dark:divide-border/30">
                    {group.members
                      .filter(m => m.name.toLowerCase().includes(searchTerm.toLowerCase()) || m.email.toLowerCase().includes(searchTerm.toLowerCase()))
                      .map((member) => (
                        <tr key={member.id} className="group hover:bg-primary/[0.01] transition-colors">
                          <td className="px-6 py-3.5">
                            <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-surface-highest/12 border border-border/30 dark:border-border/40 overflow-hidden flex items-center justify-center font-black group-hover:scale-105 transition-transform text-[10px]">
                                {member.avatar ? (
                                  <img src={member.avatar} alt={member.name} className="w-full h-full object-cover opacity-60 group-hover:opacity-100 transition-opacity" />
                                ) : (
                                  getNameInitials(member.name)
                                )}
                              </div>
                              <div>
                                <span className="block font-black text-sm leading-tight">{member.name}</span>
                                <span className="text-[8px] font-bold text-muted-foreground/20 uppercase tracking-widest">
                                  {member.isCompanyAdmin
                                    ? 'Company Admin'
                                    : member.membershipState === 'invited'
                                      ? 'Invited'
                                      : member.membershipState === 'expired'
                                        ? 'Invite Expired'
                                        : 'Active'}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-3.5">
                            <div className="flex items-center gap-1.5 px-1.5 py-0.5 rounded-md bg-surface-highest/8 border border-border/25 dark:border-border/35 w-fit">
                              <Shield className={`w-2.5 h-2.5 ${member.role === 'Group Admin' ? 'text-primary' : 'text-muted-foreground/20'}`} />
                              <span className="text-[9px] font-black uppercase tracking-widest">{member.role}</span>
                            </div>
                          </td>
                          <td className="px-6 py-3.5 align-top">
                            {member.membershipState !== 'joined' ? (
                              <span className="text-[9px] font-bold text-muted-foreground/25">—</span>
                            ) : member.role === 'Group Admin' ? (
                              <span className="text-[9px] font-bold text-muted-foreground/40 uppercase tracking-widest">Full</span>
                            ) : !canManage || member.email === authUser?.email ? (
                              <span className="text-[9px] font-medium text-muted-foreground/60">
                                {DOCUMENT_SENSITIVITY_LABELS[
                                  (member.maxDocumentSensitivity || 'INTERNAL_USE') as keyof typeof DOCUMENT_SENSITIVITY_LABELS
                                ] || (member.maxDocumentSensitivity || 'INTERNAL_USE')}
                              </span>
                            ) : (
                              <select
                                className="max-w-[180px] w-full text-[10px] font-semibold rounded-lg border border-border/30 bg-background/60 py-1.5 px-2"
                                value={member.maxDocumentSensitivity || 'INTERNAL_USE'}
                                onChange={(e) => {
                                  void handleDocSensitivityChange(member, e.target.value);
                                }}
                                disabled={updateMemberRoleMutation.isPending}
                              >
                                {DOCUMENT_SENSITIVITY_LEVELS.map((k) => (
                                  <option key={k} value={k}>
                                    {DOCUMENT_SENSITIVITY_LABELS[k]}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className="px-6 py-3.5">
                            <span className="text-[10px] font-medium text-muted-foreground/50">{member.email}</span>
                          </td>
                          <td className="px-6 py-3.5">
                            <span
                              className={`inline-flex items-center rounded-md px-2 py-1 text-[9px] font-black uppercase tracking-wider border ${
                                member.membershipState === 'expired'
                                  ? 'bg-warning/10 text-warning border-warning/30'
                                  : member.membershipState === 'invited'
                                    ? 'bg-info/10 text-info border-info/30'
                                    : 'bg-success/10 text-success border-success/30'
                              }`}
                            >
                              {member.membershipState === 'expired'
                                ? 'Expired'
                                : member.membershipState === 'invited'
                                  ? 'Invited'
                                  : 'Joined'}
                            </span>
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            {canManage ? (
                            member.membershipState === 'expired' && member.inviteId && canManage ? (
                              <button
                                type="button"
                                onClick={() => resendInviteMutation.mutate(member.inviteId as string)}
                                disabled={resendInviteMutation.isPending}
                                className="px-3 py-1.5 rounded-lg bg-warning/10 text-warning border border-warning/30 text-[9px] font-black uppercase tracking-widest hover:bg-warning/20 transition-all disabled:opacity-60"
                              >
                                Resend Invite
                              </button>
                            ) : member.membershipState !== 'joined' ? (
                              <span className="text-[9px] font-bold text-muted-foreground/25 uppercase tracking-widest">—</span>
                            ) : (
                              <div className="flex items-center justify-end gap-2">
                                {member.email !== authUser?.email &&
                                member.role !== 'Group Admin' ? (
                                  <button
                                    type="button"
                                    onClick={() => void handlePromoteToAdmin({ email: member.email, name: member.name })}
                                    disabled={updateMemberRoleMutation.isPending || removeMemberMutation.isPending}
                                    className="px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary border border-primary/25 text-[9px] font-black uppercase tracking-widest hover:bg-primary/20 transition-all disabled:opacity-60"
                                    title="Grant group admin access"
                                  >
                                    Make Admin
                                  </button>
                                ) : null}
                                {member.email !== authUser?.email &&
                                member.role === 'Group Admin' &&
                                !member.isCompanyAdmin ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleSetSearchMember({ email: member.email, name: member.name })}
                                    disabled={updateMemberRoleMutation.isPending || removeMemberMutation.isPending}
                                    className="px-2.5 py-1.5 rounded-lg bg-warning/10 text-warning border border-warning/25 text-[9px] font-black uppercase tracking-widest hover:bg-warning/20 transition-all disabled:opacity-60"
                                    title="Remove admin rights; keep as search member"
                                  >
                                    Set Search
                                  </button>
                                ) : null}
                                {member.email !== authUser?.email && !member.isCompanyAdmin ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleRemoveMember({ email: member.email, name: member.name })}
                                    disabled={updateMemberRoleMutation.isPending || removeMemberMutation.isPending}
                                    className="px-2.5 py-1.5 rounded-lg bg-destructive/10 text-destructive border border-destructive/25 text-[9px] font-black uppercase tracking-widest hover:bg-destructive/20 transition-all disabled:opacity-60"
                                    title="Remove from this group"
                                  >
                                    Remove
                                  </button>
                                ) : member.email === authUser?.email ? (
                                  <span className="text-[9px] font-bold text-muted-foreground/35 uppercase tracking-widest" title="You cannot change your own role here">
                                    You
                                  </span>
                                ) : member.isCompanyAdmin ? (
                                  <span
                                    className="text-[9px] font-bold text-muted-foreground/35 uppercase tracking-widest"
                                    title="Company admins stay as workspace members"
                                  >
                                    Org Admin
                                  </span>
                                ) : null}
                              </div>
                            )
                            ) : (
                              <span className="text-[9px] font-bold text-muted-foreground/25 uppercase tracking-widest">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'documents' && (
            <div className="bg-gradient-to-b from-surface-highest/24 via-surface-highest/10 to-transparent backdrop-blur-xl rounded-xl border border-border/35 dark:border-border/50 overflow-hidden">
              <div className="p-6 border-b border-border/25 dark:border-border/40 bg-gradient-to-r from-primary/12 via-primary/5 to-transparent flex justify-between items-center">
                <div>
                  <h3 className="text-base font-black">Group Assets</h3>
                  <p className="text-[10px] text-muted-foreground/40 font-bold uppercase tracking-wider">Internal Mapping</p>
                </div>
                {canManage ? (
                <button
                  type="button"
                  onClick={openGroupDocuments}
                  title="Open documents to upload"
                  className="p-2 rounded-lg bg-primary/10 text-primary border border-primary/20 hover:bg-primary hover:text-primary-foreground transition-all"
                >
                  <Plus className="w-4 h-4" />
                </button>
                ) : null}
              </div>
              {group.documents.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <p className="text-sm font-medium text-muted-foreground/70">No documents in this workspace yet.</p>
                  {canManage ? (
                    <button
                      type="button"
                      onClick={openGroupDocuments}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-[10px] font-black uppercase tracking-widest"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Upload documents
                    </button>
                  ) : null}
                </div>
              ) : (
              <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                {group.documents.map((doc) => (
                  <div key={doc.id} className="p-4 rounded-xl bg-muted/10 border border-border/25 dark:border-border/35 hover:border-primary/25 transition-all group flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 rounded-lg border border-border/20 dark:border-border/35 bg-background/50 text-muted-foreground/40 group-hover:text-primary group-hover:bg-primary/10 transition-all">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <button
                            type="button"
                            disabled={openDocBusyId === String(doc.id)}
                            className="font-bold text-xs leading-tight text-left hover:text-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 rounded-sm disabled:opacity-70 disabled:cursor-wait inline-flex items-center gap-1.5"
                            onClick={() => {
                              void handleOpenGroupDocument({ id: doc.id, name: doc.name, type: doc.type });
                            }}
                            title="Open document"
                          >
                            {openDocBusyId === String(doc.id) ? (
                              <Loader2 className="w-3 h-3 animate-spin text-primary" />
                            ) : null}
                            <span className="truncate max-w-[200px]">{doc.name}</span>
                          </button>
                          <DocumentSensitivityBadge level={doc.sensitivityLevel} density="compact" />
                        </div>
                        <div className="flex items-center gap-1.5 text-[8px] text-muted-foreground/30 font-black uppercase tracking-widest">
                          <span>{doc.size}</span>
                          <span className="w-1 h-1 rounded-full bg-border/20" />
                          <span>{doc.date}</span>
                        </div>
                      </div>
                    </div>
                    <div className={`px-1.5 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest ${doc.status === 'Healthy' ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'}`}>
                      {doc.status}
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>
          )}

          {activeTab === 'settings' && (
            <>
              {/* ── Email Mailbox Panel ──────────────────────────────── */}
              <GroupEmailMailboxPanel
                groupId={String(group.id)}
                orgId={String(authUser?.orgId ?? '')}
                canManage={canManage}
              />

              <div
                className={
                  isCompanyAdmin
                    ? 'grid grid-cols-1 gap-6 lg:grid-cols-3'
                    : 'flex flex-col gap-6'
                }
              >
                <div
                  className={
                    isCompanyAdmin
                      ? 'lg:col-span-2 bg-gradient-to-b from-surface-highest/24 via-surface-highest/10 to-transparent border border-border/35 dark:border-border/50 rounded-xl p-6 space-y-6'
                      : 'bg-gradient-to-b from-surface-highest/24 via-surface-highest/10 to-transparent border border-border/35 dark:border-border/50 rounded-xl p-6 space-y-6'
                  }
                >
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground/30" htmlFor="group-identity-name">Identity Name</label>
                      <input
                        id="group-identity-name"
                        type="text"
                        value={group.name}
                        disabled
                        readOnly
                        aria-readonly="true"
                        className="w-full bg-muted/30 border border-border/30 dark:border-border/40 rounded-xl p-3 text-base font-black outline-none cursor-not-allowed opacity-70"
                      />
                      <p className="text-[9px] text-muted-foreground/40">Group name cannot be changed after creation.</p>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground/30" htmlFor="group-description">Description</label>
                      <textarea
                        id="group-description"
                        rows={3}
                        value={descriptionDraft}
                        onChange={(e) => setDescriptionDraft(e.target.value)}
                        maxLength={2000}
                        placeholder="Workspace details from your organization."
                        className="w-full bg-background/50 border border-border/30 dark:border-border/40 rounded-xl p-3 text-xs font-medium focus:border-primary/40 outline-none transition-all resize-none"
                      />
                    </div>
                    {canManage ? (
                      <div className="space-y-2 pt-2 border-t border-border/15 border-dashed">
                        <label className="text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground/30">
                          Document sensitivity tiers
                        </label>
                        <p className="text-[10px] text-muted-foreground/50 leading-relaxed">
                          Uncheck tiers you want to block for new uploads. When every tier is enabled, the workspace uses the default (all tiers).
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {DOCUMENT_SENSITIVITY_LEVELS.map((k) => (
                            <label
                              key={k}
                              className="flex items-center gap-2 rounded-lg border border-border/25 bg-background/40 px-2.5 py-1.5 text-[10px] font-semibold cursor-pointer hover:border-primary/30"
                            >
                              <input
                                type="checkbox"
                                className="rounded border-border/40"
                                checked={policyDraft.includes(k)}
                                onChange={() => togglePolicyLevel(k)}
                              />
                              {DOCUMENT_SENSITIVITY_LABELS[k]}
                            </label>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => void saveSensitivityPolicy()}
                          disabled={updateSensitivityPolicyMutation.isPending}
                          className="mt-1 px-4 py-2 rounded-lg bg-primary/90 text-primary-foreground text-[10px] font-black uppercase tracking-widest hover:bg-primary disabled:opacity-50"
                        >
                          Save sensitivity policy
                        </button>
                      </div>
                    ) : null}

                    {/* PII Handling Policy — read-only, immutable after creation */}
                    {group.piiHandlingPolicy && (
                      <div className="space-y-2 pt-2 border-t border-border/15 border-dashed">
                        <div className="flex items-center gap-2">
                          <Shield className="h-3.5 w-3.5 text-primary/60" />
                          <label className="text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground/30">
                            PII handling policy
                          </label>
                        </div>
                        <div className="rounded-xl border border-border/25 bg-background/40 px-4 py-3 space-y-1">
                          <p className="text-[12px] font-bold text-foreground">
                            {PII_POLICY_LABELS[group.piiHandlingPolicy as PiiHandlingPolicy] || group.piiHandlingPolicy}
                          </p>
                          <p className="text-[10px] leading-relaxed text-muted-foreground/50">
                            {PII_POLICY_DESCRIPTIONS[group.piiHandlingPolicy as PiiHandlingPolicy] || ''}
                          </p>
                        </div>
                        <p className="text-[9px] text-muted-foreground/35 italic">
                          Set at creation — this policy cannot be modified.
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="pt-6 border-t border-border/20 dark:border-border/35 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={resetDescription}
                      disabled={!descriptionDirty || updateDescriptionMutation.isPending}
                      className="px-4 py-2 rounded-lg hover:bg-muted text-[10px] font-bold transition-all disabled:opacity-40 disabled:pointer-events-none"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveDescription()}
                      disabled={!descriptionDirty || updateDescriptionMutation.isPending}
                      className="px-6 py-2 rounded-lg bg-primary text-primary-foreground text-[10px] font-black uppercase tracking-widest shadow-lg shadow-primary/10 disabled:opacity-50"
                    >
                      {updateDescriptionMutation.isPending ? 'Saving…' : 'Update Manifest'}
                    </button>
                  </div>
                </div>

                {isCompanyAdmin ? (
                  <div className="bg-gradient-to-b from-destructive/12 via-destructive/6 to-transparent border border-destructive/30 rounded-xl p-6 space-y-4">
                    <div className="flex items-center gap-2 text-destructive">
                      <AlertCircle className="w-5 h-5" />
                      <h4 className="text-sm font-black uppercase">Danger Zone</h4>
                    </div>
                    <p className="text-[10px] text-destructive/60 font-medium leading-relaxed">
                      Permanently delete this workspace and all associated data. Only organization administrators can perform this action.
                    </p>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => void handleDeleteGroup()}
                      className="w-full py-3 rounded-xl bg-destructive text-destructive-foreground text-[10px] font-black uppercase tracking-widest hover:bg-destructive/90 transition-all shadow-glass flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      Delete group
                    </button>
                  </div>
                ) : null}
              </div>
              {!isCompanyAdmin && (
                <div className="rounded-xl border border-border/30 dark:border-border/45 bg-gradient-to-b from-surface-highest/18 to-surface-highest/8 p-5 text-[10px] font-medium leading-relaxed text-muted-foreground/80">
                  <p className="font-black uppercase tracking-widest text-muted-foreground/45 mb-1.5">Workspace lifecycle</p>
                  <p>
                    Only a company administrator can delete or deactivate this group. Contact your org admin if you need this workspace removed.
                  </p>
                </div>
              )}
            </>
          )}

          {activeTab === 'activity' && (
            <div className="bg-gradient-to-b from-surface-highest/24 via-surface-highest/10 to-transparent border border-border/30 dark:border-border/45 rounded-2xl p-8 space-y-8">
              <div className="flex justify-between items-center">
                <h3 className="text-base font-black uppercase tracking-widest italic opacity-60">Intelligence Timeline</h3>
              </div>

              <div className="relative space-y-8 before:absolute before:left-3 before:top-2 before:bottom-2 before:w-[1px] before:bg-border/20">
                {group.recentActivity.map((activity) => (
                  <div key={activity.id} className="relative pl-10 group/timeline">
                    <div className={`
                        absolute left-0 top-1 w-6 h-6 rounded-md border-2 border-background flex items-center justify-center
                        ${activity.type === 'success' ? 'bg-success text-success-foreground' :
                        activity.type === 'warning' ? 'bg-warning text-warning-foreground' :
                          'bg-primary text-primary-foreground'}
                      `}>
                      {activity.type === 'success' ? <Plus className="w-3 h-3" /> : activity.type === 'warning' ? <AlertCircle className="w-3 h-3" /> : <Activity className="w-3 h-3" />}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[9px] font-black text-muted-foreground/30 uppercase tracking-[0.2em]">{activity.timestamp}</span>
                        <span className="text-[9px] font-black text-primary/60 uppercase tracking-widest">{activity.user}</span>
                      </div>
                      <p className="text-sm font-bold text-foreground/80 group-hover/timeline:text-primary transition-colors">
                        {activity.action}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

      </div>

      {canManage ? (
      <InviteUsersToGroupModal
        isOpen={inviteOpen}
        onClose={() => setInviteOpen(false)}
        groups={groups}
        users={allUsers}
        fixedGroupId={group.id}
        fixedGroupName={group.name}
      />
      ) : null}
    </div>
  );
};
