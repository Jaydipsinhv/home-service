import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useOverview } from '@/hooks/use-overview'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { ChartCard } from '@/components/shared/chart-card'
import { DonutChart } from '@/components/charts/donut-chart'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { formatNumber, formatPercent, formatCurrency, formatDuration } from '@/lib/utils'
import { CALL_OUTCOME_COLORS, CALL_OUTCOME_LABELS } from '@/lib/constants'
import { Phone, CheckCircle, Calendar, Clock, DollarSign, Target, TrendingUp, BarChart3, XCircle, RefreshCw, Search } from 'lucide-react'
import type { DeltaMetric } from '@/types/api'

export function OverviewPage() {
  const params = useDashboardParams()
  const { data, isLoading, error, refetch } = useOverview(params)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { today, period, change } = data.overview

  const outcomeData = period.outcomeBreakdown.map(item => ({
    ...item,
    label: CALL_OUTCOME_LABELS[item.outcome] || item.outcome,
  }))

  const outcomeColors = period.outcomeBreakdown.map(item =>
    CALL_OUTCOME_COLORS[item.outcome] || '#D4D4D4'
  )

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Overview" description="At-a-glance operational health" />

      {/* Today's Live Stats */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Today</p>
        <StatRow>
          <KpiCard title="Total Calls" value={formatNumber(today.totalCalls)} icon={Phone} />
          <KpiCard title="Completed" value={formatNumber(today.completedCalls)} icon={CheckCircle} />
          <KpiCard title="Booked" value={formatNumber(today.bookedCalls)} icon={Calendar} />
          <KpiCard title="Avg Duration" value={formatDuration(today.avgDurationSeconds)} icon={Clock} />
        </StatRow>
      </div>

      {/* Period KPIs with Deltas */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">{period.label} Period</p>
        <StatRow>
          <KpiCard
            title="Total Calls"
            value={formatNumber(period.totalCalls)}
            delta={change.totalCalls as DeltaMetric}
            icon={Phone}
          />
          <KpiCard
            title="Success Rate"
            value={formatPercent(period.successRate)}
            delta={change.successRate as DeltaMetric}
            icon={TrendingUp}
          />
          <KpiCard
            title="Booking Conversion"
            value={formatPercent(period.conversionRate)}
            subtitle="BOOK-intent only"
            delta={change.conversionRate as DeltaMetric}
            icon={Target}
          />
          <KpiCard
            title="Cost / Call"
            value={formatCurrency(period.costPerCall)}
            delta={change.costPerCall as DeltaMetric}
            invertDelta
            icon={DollarSign}
          />
        </StatRow>
      </div>

      {/* Intent Breakdown */}
      {period.intentBreakdown && (
        <div>
          <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">By Intent</p>
          <StatRow>
            <KpiCard
              title="Book"
              value={`${period.intentBreakdown.book.succeeded}/${period.intentBreakdown.book.total}`}
              subtitle={period.intentBreakdown.book.total > 0
                ? `${Math.round((period.intentBreakdown.book.succeeded / period.intentBreakdown.book.total) * 100)}% success`
                : 'No calls'}
              icon={Calendar}
            />
            <KpiCard
              title="Cancel"
              value={`${period.intentBreakdown.cancel.succeeded}/${period.intentBreakdown.cancel.total}`}
              subtitle={period.intentBreakdown.cancel.total > 0
                ? `${Math.round((period.intentBreakdown.cancel.succeeded / period.intentBreakdown.cancel.total) * 100)}% success`
                : 'No calls'}
              icon={XCircle}
            />
            <KpiCard
              title="Reschedule"
              value={`${period.intentBreakdown.reschedule.succeeded}/${period.intentBreakdown.reschedule.total}`}
              subtitle={period.intentBreakdown.reschedule.total > 0
                ? `${Math.round((period.intentBreakdown.reschedule.succeeded / period.intentBreakdown.reschedule.total) * 100)}% success`
                : 'No calls'}
              icon={RefreshCw}
            />
            <KpiCard
              title="Check"
              value={`${period.intentBreakdown.check.succeeded}/${period.intentBreakdown.check.total}`}
              subtitle={period.intentBreakdown.check.total > 0
                ? `${Math.round((period.intentBreakdown.check.succeeded / period.intentBreakdown.check.total) * 100)}% success`
                : 'No calls'}
              icon={Search}
            />
          </StatRow>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Outcome Breakdown" subtitle={`${formatNumber(period.totalCalls)} calls`}>
          <DonutChart
            data={outcomeData}
            nameKey="label"
            valueKey="count"
            colors={outcomeColors}
            height={260}
          />
        </ChartCard>

        <div className="space-y-4">
          <ChartCard title="Cost Summary">
            <div className="grid grid-cols-2 gap-4">
              <KpiCard
                title="Total Cost"
                value={formatCurrency(period.totalCost)}
                delta={change.totalCost as DeltaMetric}
                invertDelta
                icon={DollarSign}
              />
              <KpiCard
                title="Cost / Booking"
                value={formatCurrency(period.costPerBooking)}
                delta={change.costPerBooking as DeltaMetric}
                invertDelta
                icon={BarChart3}
              />
            </div>
          </ChartCard>
          <ChartCard title="Key Metrics">
            <div className="grid grid-cols-2 gap-4">
              <KpiCard
                title="Jobs Booked"
                value={formatNumber(period.jobsBooked)}
                icon={Calendar}
              />
              <KpiCard
                title="Active Entities"
                value={formatNumber(period.activeEntities)}
              />
            </div>
          </ChartCard>
        </div>
      </div>
    </div>
  )
}
