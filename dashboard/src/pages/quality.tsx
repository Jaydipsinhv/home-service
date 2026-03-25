import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useQuality } from '@/hooks/use-quality'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { ChartCard } from '@/components/shared/chart-card'
import { GaugeChart } from '@/components/charts/gauge-chart'
import { RadarChart } from '@/components/charts/radar-chart'
import { DonutChart } from '@/components/charts/donut-chart'
import { BarChart } from '@/components/charts/bar-chart'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { formatNumber, formatPercent } from '@/lib/utils'
import { INTENT_LABELS, CUSTOMER_TYPE_LABELS, CHART_COLORS, getEscalationReasonLabel } from '@/lib/constants'
import { MessageSquare, Bug, AlertTriangle } from 'lucide-react'

export function QualityPage() {
  const params = useDashboardParams()
  const { data, isLoading, error, refetch } = useQuality(params)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const {
    qualityScore,
    intentDistribution,
    customerTypeSplit,
    avgTurnsPerCall,
    errorRate,
    escalationRate,
    escalationReasons,
    conversionByCustomerType,
    retryOutcomeCorrelation,
  } = data.quality

  const intentData = intentDistribution.map(item => ({
    ...item,
    label: INTENT_LABELS[item.intent] || item.intent,
  }))

  const customerTypeData = [
    { name: 'New', value: customerTypeSplit.new },
    { name: 'Returning', value: customerTypeSplit.returning },
  ]

  const radarIndicators = [
    { name: 'Completion', max: 100 },
    { name: 'No Escalation', max: 100 },
    { name: 'Low Error', max: 100 },
    { name: 'Booking Conv.', max: 100 },
    { name: 'Efficiency', max: 100 },
  ]

  const radarValues = [
    qualityScore.completionRate,
    qualityScore.noEscalationRate,
    qualityScore.lowErrorRate,
    qualityScore.bookingConversion,
    qualityScore.efficiency,
  ]

  const conversionByCustomerTypeData = (conversionByCustomerType || []).map(item => ({
    ...item,
    label: CUSTOMER_TYPE_LABELS[item.customerType] || item.customerType,
  }))

  const retryBucketLabels: Record<string, string> = {
    '0': '0 retries',
    '1': '1 retry',
    '2-3': '2-3 retries',
    '4+': '4+ retries',
  }

  const retryOutcomeData = (retryOutcomeCorrelation || []).map(item => ({
    ...item,
    label: retryBucketLabels[item.retryBucket] || item.retryBucket,
  }))

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Quality Metrics" description="Agent quality score and performance dimensions" />

      {/* Quality Score Gauge + Radar */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Overall Quality Score">
          <GaugeChart value={qualityScore.overall} label="%" height={200} />
        </ChartCard>

        <ChartCard title="Quality Dimensions">
          <RadarChart indicators={radarIndicators} values={radarValues} height={260} />
        </ChartCard>
      </div>

      {/* Distribution Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Intent Distribution">
          <DonutChart data={intentData} nameKey="label" valueKey="count" />
        </ChartCard>

        <ChartCard title="Customer Type Split">
          <DonutChart
            data={customerTypeData}
            nameKey="name"
            valueKey="value"
            colors={[CHART_COLORS.blue, CHART_COLORS.emerald]}
          />
        </ChartCard>
      </div>

      {/* KPI Cards */}
      <StatRow columns={3}>
        <KpiCard
          title="Avg Turns / Call"
          value={formatNumber(avgTurnsPerCall)}
          icon={MessageSquare}
        />
        <KpiCard
          title="Error Rate"
          value={formatPercent(errorRate)}
          icon={Bug}
        />
        <KpiCard
          title="Escalation Rate"
          value={formatPercent(escalationRate)}
          icon={AlertTriangle}
        />
      </StatRow>

      {/* Escalation Reasons */}
      <ChartCard title="Escalation Reasons">
        <BarChart
          data={escalationReasons.map(item => ({ ...item, reason: getEscalationReasonLabel(item.reason) }))}
          xKey="reason"
          yKey="count"
          layout="vertical"
          color={CHART_COLORS.amber}
          height={250}
        />
      </ChartCard>

      {/* Conversion & Retry Analysis */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Conversion by Customer Type">
          <BarChart data={conversionByCustomerTypeData} xKey="label" yKey="bookingRate" color={CHART_COLORS.blue} />
        </ChartCard>

        <ChartCard title="Booking Rate by Retry Count">
          <BarChart data={retryOutcomeData} xKey="label" yKey="bookingRate" color={CHART_COLORS.amber} formatY={(v) => `${v}%`} />
        </ChartCard>
      </div>
    </div>
  )
}
