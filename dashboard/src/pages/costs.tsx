import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useCosts } from '@/hooks/use-costs'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { ChartCard } from '@/components/shared/chart-card'
import { DonutChart } from '@/components/charts/donut-chart'
import { BarChart } from '@/components/charts/bar-chart'
import { StackedBarChart } from '@/components/charts/stacked-bar-chart'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { formatCurrency } from '@/lib/utils'
import { PROVIDER_LABELS, INTENT_LABELS, CHART_COLORS } from '@/lib/constants'
import { DollarSign, Banknote } from 'lucide-react'

export function CostsPage() {
  const params = useDashboardParams()
  const { data, isLoading, error, refetch } = useCosts(params)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { total, breakdown, avgPerCall, trend, byIntent } = data.costs

  const breakdownData = Object.entries(breakdown)
    .filter(([_, value]) => value > 0)
    .map(([key, value]) => ({
      name: PROVIDER_LABELS[key] || key,
      value,
    }))

  const providerKeys = Object.keys(breakdown) as Array<keyof typeof breakdown>
  const trendSeries = providerKeys
    .filter(key => breakdown[key] > 0)
    .map((key, i) => ({
      key,
      label: PROVIDER_LABELS[key] || key,
      color: [CHART_COLORS.blue, CHART_COLORS.emerald, CHART_COLORS.violet, CHART_COLORS.amber, CHART_COLORS.red][i % 5],
    }))

  const byIntentData = (byIntent || []).map(item => ({
    ...item,
    label: INTENT_LABELS[item.intent] || item.intent,
  }))

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Cost Analytics" description="Provider cost breakdown and spend trends" />

      {/* KPIs */}
      <StatRow columns={2}>
        <KpiCard title="Total Cost" value={formatCurrency(total)} icon={DollarSign} />
        <KpiCard title="Avg Cost / Call" value={formatCurrency(avgPerCall)} icon={Banknote} />
      </StatRow>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Cost Breakdown by Provider" subtitle={`Total: ${formatCurrency(total)}`}>
          <DonutChart data={breakdownData} nameKey="name" valueKey="value" height={280} />
        </ChartCard>

        <ChartCard title="Cost Trend by Provider">
          <StackedBarChart
            data={trend}
            xKey="date"
            series={trendSeries}
            height={280}
          />
        </ChartCard>
      </div>

      {/* Cost by Intent */}
      <ChartCard title="Cost by Intent">
        <BarChart data={byIntentData} xKey="label" yKey="avgCost" color={CHART_COLORS.violet} />
      </ChartCard>
    </div>
  )
}
