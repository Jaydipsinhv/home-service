import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useROI } from '@/hooks/use-roi'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { ChartCard } from '@/components/shared/chart-card'
import { GaugeChart } from '@/components/charts/gauge-chart'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { formatCurrency, formatNumber } from '@/lib/utils'
import { CHART_COLORS } from '@/lib/constants'
import {
  PiggyBank, TrendingUp, DollarSign, Phone, Clock, Users,
} from 'lucide-react'
import type { DeltaMetric } from '@/types/api'

export function ROIPage() {
  const params = useDashboardParams()
  const { data, isLoading, error, refetch } = useROI(params)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { metrics, volume, assumptions, change } = data.roi

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="ROI Calculator" description="Return on investment and cost savings analysis" />

      {/* Hero KPIs */}
      <StatRow columns={2}>
        <KpiCard
          title="Total Savings"
          value={formatCurrency(metrics.totalSavings)}
          delta={change.totalSavings as DeltaMetric}
          icon={PiggyBank}
          className="border-emerald-200 bg-emerald-50/50"
        />
        <KpiCard
          title="Annual Projection"
          value={formatCurrency(metrics.annualProjection)}
          delta={change.annualProjection as DeltaMetric}
          icon={TrendingUp}
        />
      </StatRow>

      {/* Savings Gauge + ROI */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Savings Percentage">
          <GaugeChart
            value={Math.round(metrics.savingsPercentage)}
            max={100}
            label="%"
            height={200}
            color={CHART_COLORS.emerald}
          />
        </ChartCard>

        <ChartCard title="ROI Percentage">
          <div className="flex flex-col items-center justify-center py-6">
            <p className="text-4xl font-bold tabular-nums text-foreground">
              {(metrics.roiPercentage ?? 0).toFixed(0)}%
            </p>
            <p className="mt-1 text-sm text-muted-foreground">Return on Investment</p>
            {change?.roiPercentage && (
              <p className={`mt-2 text-xs ${(change.roiPercentage as DeltaMetric).direction === 'up' ? 'text-emerald-600' : 'text-red-500'}`}>
                {(change.roiPercentage as DeltaMetric).direction === 'up' ? '+' : ''}{(change.roiPercentage as DeltaMetric).percentage.toFixed(1)}% vs previous period
              </p>
            )}
          </div>
        </ChartCard>
      </div>

      {/* Cost Comparison */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Cost Comparison</p>
        <StatRow columns={3}>
          <KpiCard
            title="AI Cost / Call"
            value={formatCurrency(metrics.aiCostPerCall)}
            icon={DollarSign}
          />
          <KpiCard
            title="Human Equivalent"
            value={formatCurrency(metrics.totalHumanEquivalent)}
            icon={DollarSign}
          />
          <KpiCard
            title="Savings / Call"
            value={formatCurrency(metrics.savingsPerCall)}
            icon={PiggyBank}
          />
        </StatRow>
      </div>

      {/* Volume Stats */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Volume</p>
        <StatRow columns={3}>
          <KpiCard
            title="Total Calls"
            value={formatNumber(volume.totalCalls)}
            icon={Phone}
          />
          <KpiCard
            title="Hours Handled"
            value={(volume.hoursHandled ?? 0).toFixed(1)}
            icon={Clock}
          />
          <KpiCard
            title="Human FTE Equivalent"
            value={(volume.humanFTEEquivalent ?? 0).toFixed(2)}
            icon={Users}
          />
        </StatRow>
      </div>

      {/* Assumptions Card */}
      <ChartCard title="Assumptions" subtitle="Inputs used for ROI calculation">
        <div className="grid grid-cols-2 gap-x-8 gap-y-3">
          <div className="flex items-center justify-between border-b border-border py-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Human Cost / Call</span>
            <span className="text-sm font-medium text-foreground">{formatCurrency(assumptions.humanCostPerCall)}</span>
          </div>
          <div className="flex items-center justify-between border-b border-border py-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Human Cost / Hour</span>
            <span className="text-sm font-medium text-foreground">{formatCurrency(assumptions.humanCostPerHour)}</span>
          </div>
          <div className="flex items-center justify-between border-b border-border py-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Inefficiency Multiplier</span>
            <span className="text-sm font-medium text-foreground">{assumptions.humanInefficiencyMultiplier}x</span>
          </div>
          <div className="flex items-center justify-between border-b border-border py-1.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Working Hours / Day</span>
            <span className="text-sm font-medium text-foreground">{assumptions.workingHoursPerDay}h</span>
          </div>
        </div>
      </ChartCard>
    </div>
  )
}
