import React from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { Skeleton } from './Skeleton';
import { cn } from '../../utils/cn';

export interface TrendingInfo {
  value: string;
  label: string;
  isPositive: boolean;
}

export interface StatCardProps {
  label: string;
  value?: string | number;
  trend?: TrendingInfo;
  icon: React.ReactNode;
  isPulse?: boolean;
  loading?: boolean;
  className?: string;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  trend,
  isPulse,
  loading,
  icon,
  className
}) => (
  <div className={cn(
    "relative isolate min-w-0 overflow-hidden rounded-2xl border border-border/30 bg-gradient-to-b from-surface-highest/65 to-surface-highest/35 p-4 group cursor-default transition-all hover:border-border/45 dark:border-border/45 dark:hover:border-border/60",
    className
  )}>
    <div className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-br from-primary/16 via-primary/8 to-transparent opacity-95 transition-opacity duration-300 group-hover:opacity-100 dark:from-primary/22 dark:via-primary/10 dark:to-transparent" />
    <div className="pointer-events-none absolute inset-0 -z-10 rounded-2xl ring-1 ring-inset ring-white/35 dark:ring-white/5" />

    <div className="mb-3 flex items-start justify-between gap-2">
      <div className="relative grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-primary/35 bg-primary/[0.12] text-primary shadow-[0_0_0_1px_hsl(var(--background)/0.55),0_10px_22px_-12px_hsl(var(--primary)/0.85)] backdrop-blur-sm transition-transform duration-300 group-hover:scale-[1.03] dark:border-primary/45 dark:bg-primary/[0.2]">
        {icon}
      </div>
      {trend && (
        <div
          className={cn(
            "flex max-w-[60%] items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider tabular-nums backdrop-blur-sm",
            trend.isPositive
              ? "border-success/35 bg-success/[0.12] text-success dark:border-success/45 dark:bg-success/[0.2]"
              : "border-destructive/35 bg-destructive/[0.12] text-destructive dark:border-destructive/45 dark:bg-destructive/[0.2]"
          )}
          title={trend.value}
        >
          {trend.isPositive ? <TrendingUp className="h-2.5 w-2.5 shrink-0" /> : <TrendingDown className="h-2.5 w-2.5 shrink-0" />}
          <span className="truncate">{trend.value}</span>
        </div>
      )}
    </div>

    <p className="mb-1 text-[9px] font-bold uppercase tracking-[0.2em] text-muted-foreground/65 dark:text-muted-foreground/55">{label}</p>
    {loading ? (
      <Skeleton className="mb-1 h-7 w-20 rounded-lg" />
    ) : (
      <h3 className="truncate text-2xl font-extrabold tracking-tight text-foreground tabular-nums" title={String(value ?? '')}>
        {value}
      </h3>
    )}

    <div className={cn("mt-2 flex min-w-0 items-center gap-1.5 text-[9px] font-bold uppercase tracking-widest", isPulse ? "text-primary" : "text-muted-foreground/40")}>
      {isPulse ? <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary shadow-glass" /> : null}
      <span className="truncate" title={trend?.label || 'Org total'}>{trend?.label || 'Org total'}</span>
    </div>
  </div>
);
