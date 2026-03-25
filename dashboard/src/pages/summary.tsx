import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useSummary } from '@/hooks/use-summary'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { GaugeChart } from '@/components/charts/gauge-chart'
import { ChartCard } from '@/components/shared/chart-card'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { formatNumber, formatPercent, formatCurrency, formatDuration } from '@/lib/utils'
import {
  Phone, CheckCircle, Calendar, Building2,
  TrendingUp, Target, Clock,
  DollarSign, Banknote, Receipt, PiggyBank,
  MessageSquare, AlertTriangle, Bug,
} from 'lucide-react'
import type { DeltaMetric } from '@/types/api'

export function SummaryPage() {
  const params = useDashboardParams()
  const { data, isLoading, error, refetch } = useSummary(params)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { volume, performance, cost, quality, change } = data.summary

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Executive Summary" description="High-level KPIs across all dimensions" />

      {/* Volume Row */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Volume</p>
        <StatRow>
          <KpiCard
            title="Total Calls"
            value={formatNumber(volume.totalCalls)}
            delta={change.totalCalls as DeltaMetric}
            icon={Phone}
          />
          <KpiCard
            title="Completed Calls"
            value={formatNumber(volume.completedCalls)}
            delta={change.completedCalls as DeltaMetric}
            icon={CheckCircle}
          />
          <KpiCard
            title="Booked Calls"
            value={formatNumber(volume.bookedCalls)}
            delta={change.bookedCalls as DeltaMetric}
            icon={Calendar}
          />
          <KpiCard
            title="Active Entities"
            value={formatNumber(volume.activeEntities)}
            delta={change.activeEntities as DeltaMetric}
            icon={Building2}
          />
        </StatRow>
      </div>

      {/* Performance Row */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Performance</p>
        <StatRow>
          <KpiCard
            title="Success Rate"
            value={formatPercent(performance.successRate)}
            delta={change.successRate as DeltaMetric}
            icon={TrendingUp}
          />
          <KpiCard
            title="Conversion Rate"
            value={formatPercent(performance.conversionRate)}
            delta={change.conversionRate as DeltaMetric}
            icon={Target}
          />
          <KpiCard
            title="Avg Duration"
            value={formatDuration(performance.avgDurationSeconds)}
            delta={change.avgDurationSeconds as DeltaMetric}
            icon={Clock}
          />
        </StatRow>
      </div>

      {/* Cost Row */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Cost</p>
        <StatRow>
          <KpiCard
            title="Total Cost"
            value={formatCurrency(cost.totalCost)}
            delta={change.totalCost as DeltaMetric}
            invertDelta
            icon={DollarSign}
          />
          <KpiCard
            title="Cost / Call"
            value={formatCurrency(cost.avgCostPerCall)}
            delta={change.avgCostPerCall as DeltaMetric}
            invertDelta
            icon={Banknote}
          />
          <KpiCard
            title="Cost / Booking"
            value={formatCurrency(cost.avgCostPerBooking)}
            delta={change.avgCostPerBooking as DeltaMetric}
            invertDelta
            icon={Receipt}
          />
          <KpiCard
            title="Savings vs Human"
            value={formatCurrency(cost.savingsVsHuman)}
            delta={change.savingsVsHuman as DeltaMetric}
            icon={PiggyBank}
          />
        </StatRow>
      </div>

      {/* Quality Row */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Quality</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ChartCard title="Quality Score">
            <GaugeChart value={quality.qualityScore} label="%" height={160} />
          </ChartCard>
          <KpiCard
            title="Avg Turns / Call"
            value={formatNumber(quality.avgTurnsPerCall)}
            delta={change.avgTurnsPerCall as DeltaMetric}
            invertDelta
            icon={MessageSquare}
          />
          <KpiCard
            title="Escalation Rate"
            value={formatPercent(quality.escalationRate)}
            delta={change.escalationRate as DeltaMetric}
            invertDelta
            icon={AlertTriangle}
          />
          <KpiCard
            title="Error Rate"
            value={formatPercent(quality.errorRate)}
            delta={change.errorRate as DeltaMetric}
            invertDelta
            icon={Bug}
          />
        </div>
      </div>
    </div>
  )
}
