import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { usePerformance } from '@/hooks/use-performance'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { ChartCard } from '@/components/shared/chart-card'
import { AreaChart } from '@/components/charts/area-chart'
import { BarChart } from '@/components/charts/bar-chart'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { formatNumber, formatPercent } from '@/lib/utils'
import { CALL_OUTCOME_LABELS, VOICE_PROVIDER_LABELS, CHART_COLORS } from '@/lib/constants'
import { Timer, Zap, Volume2, Shield } from 'lucide-react'
import type { DeltaMetric } from '@/types/api'

export function PerformancePage() {
  const params = useDashboardParams()
  const { data, isLoading, error, refetch } = usePerformance(params)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { latency, bargeIn, reliability, change } = data.performance

  const providerData = latency.byProvider.map(item => ({
    ...item,
    name: VOICE_PROVIDER_LABELS[item.provider] || item.provider,
  }))

  const outcomeData = bargeIn.byOutcome.map(item => ({
    ...item,
    name: CALL_OUTCOME_LABELS[item.outcome] || item.outcome,
  }))

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Agent Performance" description="Response latency, barge-in rates, and reliability metrics" />

      {/* KPI Row */}
      <StatRow>
        <KpiCard
          title="Avg Latency"
          value={`${formatNumber(latency.avgMs)}ms`}
          icon={Timer}
          delta={change.avgLatency as DeltaMetric}
          invertDelta
        />
        <KpiCard
          title="Worst Latency"
          value={`${formatNumber(latency.worstMs)}ms`}
          icon={Zap}
        />
        <KpiCard
          title="Barge-In Rate"
          value={formatPercent(bargeIn.bargeInRate)}
          icon={Volume2}
          delta={change.bargeInRate as DeltaMetric}
          invertDelta
        />
        <KpiCard
          title="Watchdog Recovery Rate"
          value={formatPercent(reliability.watchdogRecoveryRate)}
          icon={Shield}
          invertDelta
        />
      </StatRow>

      {/* Latency Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Response Latency Trend" subtitle={`${formatNumber(latency.callsWithData)} calls`}>
          <div className="space-y-2">
            <AreaChart
              data={latency.trend}
              xKey="date"
              yKey="avgLatencyMs"
              color={CHART_COLORS.blue}
              height={120}
            />
            <AreaChart
              data={latency.trend}
              xKey="date"
              yKey="maxLatencyMs"
              color={CHART_COLORS.red}
              height={120}
            />
            <div className="flex items-center justify-center gap-4 pt-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: CHART_COLORS.blue }} />
                Avg Latency
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: CHART_COLORS.red }} />
                Max Latency
              </span>
            </div>
          </div>
        </ChartCard>

        <ChartCard title="Latency by Voice Provider">
          <BarChart
            data={providerData}
            xKey="name"
            yKey="avgLatencyMs"
            color={CHART_COLORS.blue}
            height={260}
          />
        </ChartCard>
      </div>

      {/* Barge-In Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Barge-In Trend" subtitle={`${formatNumber(bargeIn.totalBargeIns)} total barge-ins`}>
          <AreaChart
            data={bargeIn.trend}
            xKey="date"
            yKey="avgBargeIns"
            color={CHART_COLORS.violet}
            height={260}
          />
        </ChartCard>

        <ChartCard title="Barge-In by Outcome">
          <BarChart
            data={outcomeData}
            xKey="name"
            yKey="avgBargeIns"
            color={CHART_COLORS.amber}
            height={260}
          />
        </ChartCard>
      </div>

      {/* Reliability Section */}
      <div>
        <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Reliability</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard title="Total Calls" value={formatNumber(reliability.totalCalls)} />
          <KpiCard title="Watchdog Recoveries" value={formatNumber(reliability.watchdogRecoveries)} />
          <KpiCard title="EL Reconnects" value={formatNumber(reliability.elReconnects)} />
          <KpiCard title="Avg Fn Calls / Call" value={formatNumber(reliability.avgFunctionCallsPerCall)} />
          <KpiCard title="Avg Fn Call Time" value={`${formatNumber(reliability.avgFunctionCallMs)}ms`} />
        </div>
      </div>

      {/* Function Call Trend */}
      <ChartCard title="Function Call Trend">
        <AreaChart
          data={reliability.functionCallTrend}
          xKey="date"
          yKey="avgFunctionCalls"
          color={CHART_COLORS.emerald}
          height={260}
        />
      </ChartCard>
    </div>
  )
}
