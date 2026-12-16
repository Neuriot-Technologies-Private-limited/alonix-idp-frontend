import React from 'react';
import { useTranslation } from 'react-i18next';
import { UserPlus, Mail, Users, UserCheck, ChevronDown, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useUsers, userService, isPendingInviteUser, type User } from '../../services/userService';
import { useGroupHealth } from '../../hooks/queries/admin';
import { InviteUsersToGroupModal } from '../groups/modals/InviteUsersToGroupModal';
import { Loader } from '../../components/ui/Loader';
import { cn } from '../../utils/cn';
import { Pagination } from '../../components/ui/Pagination';
import { SearchInput } from '../../components/ui/SearchInput';
import { useRbac } from '../../hooks/useRbac';
import { useAuthStore } from '../../stores/authStore';
import { useAlert } from '../../components/alert';
import { StatusBadge, RoleBadge } from './userManagement/UserManagementBadges';
import { UserRowActions } from './userManagement/UserRowActions';
import { EditUserModal } from './userManagement/EditUserModal';
import { pickManagedGroupId } from './userManagement/pickManagedGroupId';
import { matchesGroupFilter } from './userManagement/matchesGroupFilter';
import {
  canResendExpiredInvite,
  getExpiredInviteTargets,
} from './userManagement/pendingInviteActions';
import { MetricStateCard } from '../../components/ui/MetricStateCard';

export const UserManagement: React.FC = () => {
  const { t } = useTranslation('users');
  const queryClient = useQueryClient();
  const { confirm, alert: appAlert } = useAlert();
  const { data: users, isLoading } = useUsers();
  const { data: groupHealthList = [] } = useGroupHealth();
  const { orgRole, hasAnyGroupAdmin, adminGroupIds } = useRbac();
  const isCompanyAdmin = orgRole === 'COMPANY_ADMIN';
  const context = useAuthStore((s) => s.context);
  const activeGroupId = context?.activeGroupId ?? null;
  const activeGroupNameNorm =
    context?.groups?.find((g) => g.groupId === activeGroupId)?.groupName?.trim().toLowerCase() ?? '';
  const adminIdSet = React.useMemo(
    () => (!isCompanyAdmin && adminGroupIds?.length ? new Set(adminGroupIds.map(String)) : null),
    [isCompanyAdmin, adminGroupIds]
  );

  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [inviteFixedGroupId, setInviteFixedGroupId] = React.useState<string | undefined>();
  const [inviteFixedGroupName, setInviteFixedGroupName] = React.useState<string | undefined>();
  const [editUser, setEditUser] = React.useState<User | null>(null);
  const [search, setSearch] = React.useState('');
  const [groupFilter, setGroupFilter] = React.useState('All');
  const [statusFilter, setStatusFilter] = React.useState('All');
  const [currentPage, setCurrentPage] = React.useState(1);
  const itemsPerPage = 8;

  const openInviteHeader = () => {
    setInviteFixedGroupId(undefined);
    setInviteFixedGroupName(undefined);
    setInviteOpen(true);
  };

  const baseUsers = React.useMemo(() => {
    if (!users) return [];
    if (isCompanyAdmin) return users;
    if (!hasAnyGroupAdmin || !adminIdSet) return [];
    // Backend already scopes directory for group admins; keep client guard for legacy APIs.
    return users.filter(
      (u: User) =>
        adminIdSet.has(String(u.groupID)) ||
        Boolean(u.workspaces?.some((w) => w.groupId && adminIdSet.has(String(w.groupId))))
    );
  }, [users, isCompanyAdmin, hasAnyGroupAdmin, adminIdSet]);

  const usersInScope = React.useMemo(() => {
    if (!baseUsers.length) return [];
    // Company admin directory is org-wide. Navbar workspace must not hide users
    // who are not yet members of the active group (incl. the company admin).
    // Use the "All Groups" filter below to narrow by workspace.
    if (isCompanyAdmin) return baseUsers;

    const matchesActiveWorkspace = (u: User) => {
      if (!activeGroupId) return true;
      const gid = String(activeGroupId);
      if (String(u.groupID) === gid) return true;
      if (u.workspaces?.some((w) => String(w.groupId) === gid)) return true;
      if (u.pendingInvites?.some((p) => String(p.groupId) === gid)) return true;
      // Company admins belong to every workspace even without a membership row.
      if (u.role === 'COMPANY_ADMIN') return true;
      const gname = String(u.group || '').trim().toLowerCase();
      if (activeGroupNameNorm && gname === activeGroupNameNorm) return true;
      return false;
    };
    return baseUsers.filter(matchesActiveWorkspace);
  }, [baseUsers, activeGroupId, activeGroupNameNorm, isCompanyAdmin]);

  React.useEffect(() => {
    setCurrentPage(1);
    setGroupFilter('All');
  }, [activeGroupId]);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [search, groupFilter, statusFilter]);

  const statuses = ['All', 'Active', 'Inactive', 'Pending'];

  const filtered = React.useMemo(() => {
    if (!usersInScope.length) return [];
    return usersInScope.filter((u: User) => {
      const q = search.toLowerCase();
      const matchSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q);
      const matchGroup = matchesGroupFilter(u, groupFilter);
      const matchStatus = statusFilter === 'All' || u.status === statusFilter;
      return matchSearch && matchGroup && matchStatus;
    });
  }, [usersInScope, search, groupFilter, statusFilter]);

  const paginatedUsers = React.useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filtered.slice(start, start + itemsPerPage);
  }, [filtered, currentPage, itemsPerPage]);

  const totalUsers = usersInScope.length;
  const activeCount = usersInScope.filter((u: User) => u.status === 'Active').length;
  const pendingCount = usersInScope.filter((u: User) => u.status === 'Pending').length;
  const hasFilters = search || groupFilter !== 'All' || statusFilter !== 'All';

  const inviteGroups = React.useMemo(() => {
    if (isCompanyAdmin) return groupHealthList;
    if (!adminGroupIds?.length) return [];
    const set = new Set(adminGroupIds.map(String));
    return groupHealthList.filter((h) => set.has(String(h.id)));
  }, [isCompanyAdmin, groupHealthList, adminGroupIds]);

  // Group admins only see users of the active workspace, so only offer that one.
  const filterGroups =
    isCompanyAdmin || !activeGroupId
      ? inviteGroups
      : inviteGroups.filter((g) => String(g.id) === String(activeGroupId));

  const invalidateUsers = () =>
    queryClient.invalidateQueries({ queryKey: ['directory-users'] });

  const patchUserCtx = React.useCallback(
    (u: User) =>
      isCompanyAdmin
        ? undefined
        : { groupId: pickManagedGroupId(u, activeGroupId, adminGroupIds) || undefined },
    [isCompanyAdmin, activeGroupId, adminGroupIds]
  );

  const handleEditSave = async (name: string) => {
    if (!editUser) return;
    await userService.patchOrgUser(editUser._id, { name }, patchUserCtx(editUser));
    await invalidateUsers();
  };

  const handleSuspend = async (u: User) => {
    const ok = await confirm({
      title: t('actions.suspend.title'),
      description: t('actions.suspend.description', { email: u.email }),
      confirmLabel: t('actions.suspend.confirmLabel'),
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await userService.patchOrgUser(u._id, { status: 'INACTIVE' }, patchUserCtx(u));
      await invalidateUsers();
      await appAlert({ title: t('actions.suspend.success'), description: u.email, variant: 'success' });
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } }; message?: string };
      await appAlert({
        title: t('actions.suspend.errorTitle'),
        description: ax.response?.data?.message || ax.message || 'Request failed',
        variant: 'danger',
      });
    }
  };

  const handleActivate = async (u: User) => {
    try {
      await userService.patchOrgUser(u._id, { status: 'ACTIVE' }, patchUserCtx(u));
      await invalidateUsers();
      await appAlert({ title: t('actions.activate.success'), description: u.email, variant: 'success' });
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } }; message?: string };
      await appAlert({
        title: t('actions.activate.errorTitle'),
        description: ax.response?.data?.message || ax.message || 'Request failed',
        variant: 'danger',
      });
    }
  };

  const handleRemoveOrgUser = async (u: User) => {
    const ok = await confirm({
      title: t('actions.remove.title'),
      description: t('actions.remove.description', { email: u.email }),
      confirmLabel: t('actions.remove.confirmLabel'),
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await userService.deleteOrgUser(u._id);
      await invalidateUsers();
      await appAlert({ title: t('actions.remove.success'), description: u.email, variant: 'success' });
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } }; message?: string };
      await appAlert({
        title: t('actions.remove.errorTitle'),
        description: ax.response?.data?.message || ax.message || 'Request failed',
        variant: 'danger',
      });
    }
  };

  const handleAddToGroup = (u: User) => {
    const gid = pickManagedGroupId(u, activeGroupId, adminGroupIds);
    const g = inviteGroups.find((h) => String(h.id) === String(gid));
    setInviteFixedGroupId(gid || undefined);
    setInviteFixedGroupName(g?.name);
    setInviteOpen(true);
  };

  const handleResendInvite = async (u: User) => {
    const targets = getExpiredInviteTargets(u);
    if (!targets.length) {
      await appAlert({
        title: t('actions.reinvite.noTargetsTitle'),
        description: t('actions.reinvite.noTargetsDescription'),
        variant: 'warning',
      });
      return;
    }
    const ok = await confirm({
      title: t('actions.reinvite.title'),
      description: t('actions.reinvite.description', { email: u.email }),
      confirmLabel: t('actions.reinvite.confirmLabel'),
      variant: 'default',
    });
    if (!ok) return;
    try {
      for (const target of targets) {
        await userService.resendGroupInvite(target.groupId, target.inviteId);
      }
      await invalidateUsers();
      await appAlert({
        title: t('actions.reinvite.success'),
        description: u.email,
        variant: 'success',
      });
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } }; message?: string };
      await appAlert({
        title: t('actions.reinvite.errorTitle'),
        description: ax.response?.data?.message || ax.message || 'Request failed',
        variant: 'danger',
      });
    }
  };

  const handleRemoveFromGroup = async (u: User) => {
    const gid = pickManagedGroupId(u, activeGroupId, adminGroupIds);
    if (!gid) {
      await appAlert({
        title: t('actions.removeFromGroup.noWorkspace.title'),
        description: t('actions.removeFromGroup.noWorkspace.description'),
        variant: 'danger',
      });
      return;
    }
    const gname = u.workspaces?.find((w) => String(w.groupId) === String(gid))?.groupName || gid;
    const ok = await confirm({
      title: t('actions.removeFromGroup.title'),
      description: t('actions.removeFromGroup.description', { email: u.email, groupName: gname }),
      confirmLabel: t('actions.removeFromGroup.confirmLabel'),
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await userService.removeUserFromGroup(gid, u.email);
      await invalidateUsers();
      await appAlert({ title: t('actions.removeFromGroup.success'), description: u.email, variant: 'success' });
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } }; message?: string };
      await appAlert({
        title: t('actions.removeFromGroup.errorTitle'),
        description: ax.response?.data?.message || ax.message || 'Request failed',
        variant: 'danger',
      });
    }
  };

  return (
    <div className="w-full min-w-0 space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-700 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:space-y-6">
      <section className="flex flex-col items-stretch justify-between gap-4 sm:flex-row sm:items-start md:items-center">
        <div className="min-w-0 space-y-1">
          <h1 className="bg-gradient-to-r from-foreground to-foreground/50 bg-clip-text font-display text-xl font-black tracking-tight text-transparent sm:text-2xl">
            {isCompanyAdmin ? t('title') : t('titleGroupAdmin')}
          </h1>
          <p className="text-[11px] font-medium tracking-wide text-muted-foreground sm:text-[12px]">
            {isCompanyAdmin
              ? t('subtitle')
              : t('subtitleGroupAdmin')}
          </p>
        </div>
        <button
          type="button"
          onClick={openInviteHeader}
          className="flex w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-primary/35 bg-gradient-to-r from-primary to-primary/90 px-5 py-3 font-bold text-[11px] uppercase tracking-widest text-primary-foreground transition-all shadow-[0_16px_32px_rgba(173,198,255,0.24)] hover:opacity-90 active:scale-95 sm:w-auto"
        >
          <UserPlus className="h-4 w-4" />
          {isCompanyAdmin ? t('inviteUser') : t('addToGroup')}
        </button>
      </section>

      <InviteUsersToGroupModal
        isOpen={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setInviteFixedGroupId(undefined);
          setInviteFixedGroupName(undefined);
        }}
        groups={inviteGroups}
        users={users ?? []}
        fixedGroupId={inviteFixedGroupId}
        fixedGroupName={inviteFixedGroupName}
      />

      <EditUserModal
        user={editUser}
        isOpen={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        onSave={handleEditSave}
      />

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <MetricStateCard label={t('stats.totalUsers')} value={totalUsers} tone="primary" icon={Users} />
        <MetricStateCard label={t('stats.active')} value={activeCount} tone="emerald" icon={UserCheck} />
        <MetricStateCard label={t('stats.pending')} value={pendingCount} tone="amber" icon={UserCheck} />
      </section>

      <section className="flex flex-col items-stretch gap-3 rounded-2xl border border-border/35 dark:border-border/50 bg-gradient-to-r from-surface-highest/26 via-surface-highest/14 to-transparent p-3 sm:p-4 md:flex-row md:flex-wrap md:items-center shadow-[0_18px_38px_-28px_hsl(var(--background)/0.9)] backdrop-blur-xl">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t('filters.searchPlaceholder')}
          showClear
          inputClassName="focus:ring-primary/20 border-border/35 dark:border-border/50 bg-surface-highest/24 dark:bg-surface-highest/16"
        />
        <div className="relative w-full shrink-0 md:w-56">
          <Users className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/55 dark:text-muted-foreground/45" />
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="w-full appearance-none truncate rounded-xl border border-border/35 dark:border-border/50 bg-surface-highest/24 dark:bg-surface-highest/16 py-3 pl-9 pr-8 text-[11px] font-black uppercase tracking-widest text-muted-foreground/75 transition-all shadow-[inset_0_1px_0_hsl(var(--foreground)/0.05)] focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="All">{t('filters.allGroups')}</option>
            {filterGroups.map((g) => (
              <option key={g.id} value={String(g.id)}>
                {g.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground/50 dark:text-muted-foreground/40" />
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 rounded-xl border border-border/35 dark:border-border/50 bg-surface-highest/30 dark:bg-surface-highest/20 p-1 shadow-[inset_0_1px_0_hsl(var(--foreground)/0.05)] md:max-w-none md:flex-initial md:shrink-0">
          {statuses.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-[9px] font-black uppercase tracking-widest transition-all',
                statusFilter === s
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25'
                  : 'text-muted-foreground/65 dark:text-muted-foreground/55 hover:text-foreground'
              )}
            >
              {s === 'All' ? t('filters.status.all') : s === 'Active' ? t('filters.status.active') : s === 'Inactive' ? t('filters.status.inactive') : t('filters.status.pending')}
            </button>
          ))}
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setGroupFilter('All');
              setStatusFilter('All');
            }}
            className="flex shrink-0 items-center gap-1 text-[9px] font-black uppercase tracking-widest text-muted-foreground/30 transition-colors hover:text-destructive"
          >
            <X className="h-3 w-3" /> {t('filters.clearFilters')}
          </button>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-border/35 dark:border-border/50 bg-gradient-to-b from-surface-highest/25 via-surface-highest/12 to-transparent shadow-xl shadow-black/5 dark:shadow-black/25 backdrop-blur-xl">
        <div className="flex items-center justify-between border-b border-border/30 dark:border-border/45 bg-gradient-to-r from-primary/14 via-primary/6 to-transparent px-4 py-3 sm:px-6">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/65 dark:text-muted-foreground/55">
            {filtered.length === 1 ? t('table.countLabel', { count: 1 }) : t('table.countLabelPlural', { count: filtered.length })}
            {hasFilters ? t('table.matchingFilters') : ''}
          </p>
        </div>
        <div className="-mx-px overflow-x-auto overscroll-x-contain sm:mx-0">
          <table className="w-full min-w-[640px] border-collapse text-left sm:min-w-0">
            <thead>
              <tr className="border-b border-border/25 dark:border-border/35 bg-muted/5">
                {['User', 'Role', 'Group', 'Status', 'Last Active', 'Actions'].map((h) => (
                  <th
                    key={h}
                    className={cn(
                      'px-4 py-3 text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground/45 dark:text-muted-foreground/35 sm:px-6',
                      h === 'Actions' && 'text-right'
                    )}
                  >
                    {h === 'User' ? t('table.headers.user') : h === 'Role' ? t('table.headers.role') : h === 'Group' ? t('table.headers.group') : h === 'Status' ? t('table.headers.status') : h === 'Last Active' ? t('table.headers.lastActive') : t('table.headers.actions')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/20 dark:divide-border/30">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-6">
                    <Loader variant="section" label={t('loading')} />
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center">
                    <p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground/30">
                      {t('table.noUsersFound')}
                    </p>
                    <p className="mt-1 text-[9px] text-muted-foreground/20">{t('table.noUsersHint')}</p>
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((user: User) => {
                  const invited = isPendingInviteUser(user);
                  return (
                  <tr
                    key={user._id}
                    className={cn(
                      'group/row transition-all hover:bg-surface-highest/8',
                      invited && 'bg-amber-500/[0.03]'
                    )}
                  >
                    <td className="px-4 py-4 sm:px-6">
                      <div className="flex items-center gap-3">
                        <div
                          className={cn(
                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-sm font-black shadow-[0_0_0_1px_hsl(var(--foreground)/0.03)]',
                            invited
                              ? 'border-dashed border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                              : 'border-primary/25 bg-gradient-to-br from-primary/25 to-primary/8 text-primary'
                          )}
                        >
                          {user.name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-bold text-foreground transition-colors group-hover/row:text-primary">
                            {user.name}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-muted-foreground/55 dark:text-muted-foreground/45">
                            <Mail className="h-3 w-3 shrink-0" /> {user.email}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 sm:px-6">
                      <RoleBadge role={user.role} />
                    </td>
                    <td className="max-w-[min(14rem,40vw)] px-4 py-4 sm:px-6">
                      <span
                        title={user.group}
                        className="inline-block max-w-full truncate rounded-lg border border-border/25 dark:border-border/40 bg-surface-highest/8 px-3 py-1.5 text-left text-[10px] font-black uppercase tracking-[0.15em] text-muted-foreground/80"
                      >
                        {user.group}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 sm:px-6">
                      <StatusBadge status={user.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 sm:px-6">
                      <span className="text-[10px] font-bold text-muted-foreground/60 dark:text-muted-foreground/50">{user.lastActive}</span>
                    </td>
                    <td className="px-4 py-4 text-right sm:px-6">
                      <UserRowActions
                        user={user}
                        canManageCompany={isCompanyAdmin}
                        canResendInvite={canResendExpiredInvite(
                          user,
                          isCompanyAdmin,
                          adminGroupIds ?? []
                        )}
                        onResendInvite={handleResendInvite}
                        onEdit={setEditUser}
                        onSuspend={handleSuspend}
                        onActivate={handleActivate}
                        onRemove={handleRemoveOrgUser}
                        onAddToGroup={handleAddToGroup}
                        onRemoveFromGroup={handleRemoveFromGroup}
                      />
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={currentPage}
          totalPages={Math.ceil(filtered.length / itemsPerPage)}
          onPageChange={setCurrentPage}
          totalItems={filtered.length}
          itemsPerPage={itemsPerPage}
        />
      </section>
    </div>
  );
};
