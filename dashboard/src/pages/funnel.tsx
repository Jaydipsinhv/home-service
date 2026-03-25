import { type ColumnDef } from '@tanstack/react-table'
import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useFunnel } from '@/hooks/use-funnel'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { ChartCard } from '@/components/shared/chart-card'
import { FunnelChart } from '@/components/charts/funnel-chart'
import { BarChart } from '@/components/charts/bar-chart'
import { DonutChart } from '@/components/charts/donut-chart'
import { DataTable } from '@/components/shared/data-table'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { formatCurrency, formatNumber } from '@/lib/utils'
import { STEP_LABELS, CHART_COLORS } from '@/lib/constants'
import { DollarSign } from 'lucide-react'

interface FieldFrictionRow {
  field: string
  totalRetries: number
  callsAffected: number
  avgRetriesPerCall: number
}

export function FunnelPage() {
  const params = useDashboardParams()
  const { data, isLoading, error, refetch } = useFunnel(params)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { bookingFunnel, stepAbandonment, costPerBooking, escalations, endCallReasons, fieldFriction } = data.funnel

  const funnelData = [
    { name: 'Total Calls', value: bookingFunnel.totalCalls },
    { name: 'Reached Intent', value: bookingFunnel.reachedIntent },
    { name: 'Intent: Book', value: bookingFunnel.intentBook },
    { name: 'Data Collection', value: bookingFunnel.reachedDataCollection },
    { name: 'Scheduling', value: bookingFunnel.reachedScheduling },
    { name: 'Slot Selection', value: bookingFunnel.reachedSlotSelection },
    { name: 'Confirmation', value: bookingFunnel.reachedConfirmation },
    { name: 'Booked', value: bookingFunnel.booked },
  ]

  const abandonmentData = stepAbandonment.map(item => ({
    ...item,
    label: STEP_LABELS[item.step] || item.step,
  }))

  const frictionColumns: ColumnDef<FieldFrictionRow, unknown>[] = [
    {
      accessorKey: 'field',
      header: 'Field',
      cell: ({ getValue }) => (
        <span className="font-medium">{STEP_LABELS[getValue() as string] || (getValue() as string)}</span>
      ),
    },
    {
      accessorKey: 'totalRetries',
      header: 'Total Retries',
      cell: ({ getValue }) => formatNumber(getValue() as number),
    },
    {
      accessorKey: 'callsAffected',
      header: 'Calls Affected',
      cell: ({ getValue }) => formatNumber(getValue() as number),
    },
    {
      accessorKey: 'avgRetriesPerCall',
      header: 'Avg Retries / Call',
      cell: ({ getValue }) => ((getValue() as number) ?? 0).toFixed(1),
    },
  ]

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Conversion Funnel" description="Booking funnel progression and drop-off analysis" />

      {/* Funnel Chart */}
      <ChartCard title="Booking Funnel">
        <FunnelChart data={funnelData} height={400} />
      </ChartCard>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Step Abandonment */}
        <ChartCard title="Step Abandonment">
          <BarChart
            data={abandonmentData}
            xKey="label"
            yKey="count"
            layout="vertical"
            color={CHART_COLORS.red}
            height={300}
          />
        </ChartCard>

        {/* Cost Per Booking + Escalations */}
        <div className="space-y-5">
          <KpiCard
            title="Cost / Booking"
            value={formatCurrency(costPerBooking)}
            icon={DollarSign}
          />

          <ChartCard title="End Call Reasons">
            <DonutChart data={endCallReasons} nameKey="reason" valueKey="count" />
          </ChartCard>
        </div>

        {/* Escalation Breakdown */}
        <ChartCard title="Escalation Breakdown" subtitle={`${formatNumber(escalations.total)} total`}>
          <BarChart
            data={escalations.byReason}
            xKey="reason"
            yKey="count"
            color={CHART_COLORS.amber}
            layout="vertical"
            height={200}
          />
        </ChartCard>
      </div>

      {/* Field Friction Table */}
      <ChartCard title="Field Friction" subtitle="Steps causing the most retries">
        <DataTable columns={frictionColumns} data={fieldFriction} />
      </ChartCard>
    </div>
  )
}
