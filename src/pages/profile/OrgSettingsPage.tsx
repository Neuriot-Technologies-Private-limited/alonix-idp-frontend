import React from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Building2, Database, ShieldCheck, Users } from 'lucide-react';
import { useRbac } from '../../hooks/useRbac';
import { cn } from '../../utils/cn';
import { ConnectorsPanel } from '../../components/admin/ConnectorsPanel';
import OrgAiSettingsPanel from '../../components/admin/OrgAiSettingsPanel';
import SubscriptionPanel from '../../components/admin/SubscriptionPanel';
import { useAuthStore } from '../../stores/authStore';
import { useDashboardState } from '../../hooks/queries/admin';
import { StatCard } from '../../components/ui/StatCard';
import { useTranslation } from 'react-i18next';
import { useBrand } from '../../brand/useBrand';
import { isSelfServeBillingEnabled } from '../../brand/brandConfig';

const OrgSettingsPage: React.FC = () => {
  const { t } = useTranslation('orgSettings');
  const brand = useBrand();
  const { orgRole, groups } = useRbac();
  const context = useAuthStore((s) => s.context);
  const user = useAuthStore((s) => s.user);
  const { data: dashboard, isLoading: dashboardLoading } = useDashboardState();
  const isCompanyAdmin = orgRole === 'COMPANY_ADMIN';
  const orgId = context?.orgId || user?.orgId || '-';
  const orgName = dashboard?.orgName || '';
  const orgSlug = dashboard?.orgSlug || '';
  const activeWorkspace =
    groups.find((g) => g.groupId === context?.activeGroupId)?.groupName ||
    t('orgSettings.stats.noActiveWorkspace');

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl pb-16 animate-in fade-in duration-500">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 rounded-xl border border-border/20 bg-surface-highest/10 px-3 py-2 text-[11px] font-bold uppercase tracking-widest text-muted-foreground transition hover:border-primary/30 hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t('back')}
        </Link>
      </div>

      <div
        className={cn(
          'relative mb-8 overflow-hidden rounded-3xl border border-border/20 dark:border-border/10 p-6 sm:p-10 shadow-2xl shadow-black/20',
          'bg-gradient-to-br from-primary/15 via-surface-highest/20 to-background'
        )}
      >
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-primary/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/4 h-48 w-48 rounded-full bg-violet/10 blur-3xl" />

        <div className="relative flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-black tracking-tight text-foreground sm:text-3xl">
              {t('orgSettings.title')}
            </h1>
            <p className="mt-1 text-sm font-medium text-muted-foreground">
              {t('orgSettings.subtitle', { brandName: brand.name })}
            </p>
          </div>

          {!isCompanyAdmin ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2 text-[12px] font-bold text-destructive">
              {t('orgSettings.forbidden')}
            </div>
          ) : null}
        </div>
      </div>

      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('orgSettings.stats.organization')}
          value={orgName || '—'}
          loading={dashboardLoading}
          trend={{ value: String(orgSlug || 'Org'), label: String(orgId || '').substring(0, 8), isPositive: true }}
          icon={<Building2 className="h-4 w-4" />}
        />
        <StatCard
          label={t('orgSettings.stats.members')}
          value={dashboard?.stats.totalUsers ?? '—'}
          loading={dashboardLoading}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label={t('orgSettings.stats.workspaces')}
          value={dashboard?.stats.totalGroups ?? groups.length}
          loading={dashboardLoading}
          trend={{ value: String(activeWorkspace || ''), label: t('orgSettings.stats.currentLabel'), isPositive: true }}
          icon={<Database className="h-4 w-4" />}
        />
        <StatCard
          label={t('orgSettings.stats.governanceRole')}
          value={String(orgRole || 'MEMBER').replace(/_/g, ' ')}
          icon={<ShieldCheck className="h-4 w-4" />}
        />
      </section>

      {/* For COMPANY_ADMIN only (route-level gating). */}
      <ConnectorsPanel />
      <OrgAiSettingsPanel />
      {isSelfServeBillingEnabled() ? <SubscriptionPanel /> : null}
    </div>
  );
};

export default OrgSettingsPage;

