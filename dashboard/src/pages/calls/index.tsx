import { useState } from 'react'
import { type ColumnDef } from '@tanstack/react-table'
import { useNavigate } from '@tanstack/react-router'
import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useCallAnalytics, useRecentCalls } from '@/hooks/use-calls'
import { PageHeader } from '@/components/layout/page-header'
import { ChartCard } from '@/components/shared/chart-card'
import { DonutChart } from '@/components/charts/donut-chart'
import { AreaChart } from '@/components/charts/area-chart'
import { BarChart } from '@/components/charts/bar-chart'
import { StackedBarChart } from '@/components/charts/stacked-bar-chart'
import { DataTable } from '@/components/shared/data-table'
import { ExportButton } from '@/components/shared/export-button'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatNumber, formatCurrency, formatDuration, formatDateTime } from '@/lib/utils'
import {
  CALL_STATUS_COLORS,
  CALL_STATUS_LABELS,
  CALL_TYPE_LABELS,
  CALL_OUTCOME_LABELS,
  INTENT_LABELS,
  DAY_OF_WEEK_LABELS,
  CHART_COLORS,
  getEscalationReasonLabel,
} from '@/lib/constants'
import { AlertTriangle } from 'lucide-react'
import type { RecentCallItem } from '@/types/api'

export function CallAnalyticsPage() {
  const params = useDashboardParams()
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [showEscalatedOnly, setShowEscalatedOnly] = useState(false)

  const { data: analyticsData, isLoading: analyticsLoading, error: analyticsError, refetch: refetchAnalytics } = useCallAnalytics(params)
  const { data: recentData, isLoading: recentLoading } = useRecentCalls({
    ...params,
    page,
    limit: 20,
    ...(showEscalatedOnly && { escalation: 'true' }),
  })

  if (analyticsLoading) return <PageSkeleton />
  if (analyticsError) return <ErrorDisplay error={analyticsError} onRetry={() => refetchAnalytics()} />
  if (!analyticsData) return null

  const { byStatus, byType, volumeOverTime, peakHours, durationDistribution, successFailureTrend, durationByIntent, durationByOutcome, successByHour, successByDayOfWeek } = analyticsData.calls

  const statusData = byStatus.map(item => ({
    ...item,
    label: CALL_STATUS_LABELS[item.status] || item.status,
  }))

  const statusColors = byStatus.map(item =>
    CALL_STATUS_COLORS[item.status] || '#D4D4D4'
  )

  const typeData = byType.map(item => ({
    ...item,
    label: CALL_TYPE_LABELS[item.type] || item.type,
  }))

  // Convert UTC hour to browser local timezone
  const utcHourToLocal = (utcHour: number): number => {
    const date = new Date()
    date.setUTCHours(utcHour, 0, 0, 0)
    return date.getHours()
  }

  const formatHourLabel = (hour: number): string =>
    hour === 0 ? '12 AM' : hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`

  const peakHoursData = (peakHours || []).map(item => {
    const localHour = utcHourToLocal(item.hour)
    return { ...item, hour: localHour, label: formatHourLabel(localHour) }
  }).sort((a, b) => a.hour - b.hour)

  const durationByIntentData = (durationByIntent || []).map(item => ({
    ...item,
    label: INTENT_LABELS[item.intent] || item.intent,
  }))

  const durationByOutcomeData = (durationByOutcome || []).map(item => ({
    ...item,
    label: CALL_OUTCOME_LABELS[item.outcome] || item.outcome,
  }))

  const successByHourData = (successByHour || []).map(item => {
    const localHour = utcHourToLocal(item.hour)
    return { ...item, hour: localHour, label: formatHourLabel(localHour) }
  }).sort((a, b) => a.hour - b.hour)

  const successByDayData = (successByDayOfWeek || []).map(item => ({
    ...item,
    label: DAY_OF_WEEK_LABELS[item.dayOfWeek],
  }))

  const columns: ColumnDef<RecentCallItem, unknown>[] = [
    {
      accessorKey: 'customerName',
      header: 'Customer',
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          {row.original.needsEscalation && (
            <span
              className="relative flex h-2 w-2 shrink-0"
              title={`Escalated${row.original.escalationReason ? `: ${getEscalationReasonLabel(row.original.escalationReason)}` : ''}`}
            >
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
            </span>
          )}
          <span className="font-medium">{row.original.customerName || 'Unknown'}</span>
        </div>
      ),
    },
    {
      accessorKey: 'entityName',
      header: 'Entity',
    },
    {
      accessorKey: 'callType',
      header: 'Type',
      cell: ({ getValue }) => (
        <Badge variant="outline" className="text-xs">
          {CALL_TYPE_LABELS[getValue() as string] || (getValue() as string)}
        </Badge>
      ),
    },
    {
      accessorKey: 'callStatus',
      header: 'Status',
      cell: ({ getValue }) => (
        <Badge variant="outline" className="text-xs">
          {CALL_STATUS_LABELS[getValue() as string] || (getValue() as string)}
        </Badge>
      ),
    },
    {
      accessorKey: 'callOutcome',
      header: 'Outcome',
      cell: ({ getValue }) => (
        <Badge variant="outline" className="text-xs">
          {CALL_OUTCOME_LABELS[getValue() as string] || (getValue() as string)}
        </Badge>
      ),
    },
    {
      accessorKey: 'callDuration',
      header: 'Duration',
      cell: ({ getValue }) => formatDuration(getValue() as number),
    },
    {
      accessorKey: 'totalCost',
      header: 'Cost',
      cell: ({ getValue }) => formatCurrency(getValue() as number),
    },
    {
      accessorKey: 'callStart',
      header: 'Started',
      cell: ({ getValue }) => formatDateTime(getValue() as string),
    },
  ]

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Call Analytics" description="Call volume, status, and trend analysis" />

      {/* Charts Section */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Status Distribution" subtitle={`${formatNumber(byStatus.reduce((s, i) => s + i.count, 0))} calls`}>
          <DonutChart data={statusData} nameKey="label" valueKey="count" colors={statusColors} />
        </ChartCard>

        <ChartCard title="Type Distribution">
          <DonutChart data={typeData} nameKey="label" valueKey="count" />
        </ChartCard>

        <ChartCard title="Volume Over Time">
          <AreaChart data={volumeOverTime} xKey="date" yKey="count" />
        </ChartCard>

        <ChartCard title="Peak Hours">
          <BarChart data={peakHoursData} xKey="label" yKey="count" color={CHART_COLORS.violet} />
        </ChartCard>

        <ChartCard title="Duration Distribution">
          <BarChart data={durationDistribution} xKey="bucket" yKey="count" color={CHART_COLORS.amber} />
        </ChartCard>

        <ChartCard title="Success / Failure Trend">
          <StackedBarChart
            data={successFailureTrend}
            xKey="date"
            series={[
              { key: 'successful', label: 'Success', color: CHART_COLORS.emerald },
              { key: 'failed', label: 'Failed', color: CHART_COLORS.red },
            ]}
          />
        </ChartCard>
      </div>

      {/* Duration Analysis */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Duration by Intent">
          <BarChart data={durationByIntentData} xKey="label" yKey="avgDuration" color={CHART_COLORS.blue} />
        </ChartCard>

        <ChartCard title="Duration by Outcome">
          <BarChart data={durationByOutcomeData} xKey="label" yKey="avgDuration" color={CHART_COLORS.emerald} />
        </ChartCard>
      </div>

      {/* Booking Rate Analysis */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Booking Rate by Hour">
          <BarChart data={successByHourData} xKey="label" yKey="bookingRate" color={CHART_COLORS.violet} />
        </ChartCard>

        <ChartCard title="Booking Rate by Day">
          <BarChart data={successByDayData} xKey="label" yKey="bookingRate" color={CHART_COLORS.amber} />
        </ChartCard>
      </div>

      {/* Recent Calls Table */}
      <ChartCard
        title="Recent Calls"
        action={
          <div className="flex items-center gap-2">
            <Button
              variant={showEscalatedOnly ? "destructive" : "outline"}
              size="sm"
              className="h-8 text-xs gap-1.5"
              onClick={() => {
                setShowEscalatedOnly(!showEscalatedOnly)
                setPage(1)
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Escalated
            </Button>
            <ExportButton
              endpoint="/dashboard/calls/export"
              params={params as Record<string, string>}
              filename="calls-export.csv"
            />
          </div>
        }
      >
        {recentLoading || !recentData ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading calls...</p>
        ) : (
          <DataTable
            columns={columns}
            data={recentData.calls}
            pagination={recentData.pagination}
            onPageChange={setPage}
            onRowClick={(row) => {
              navigate({ to: `/calls/${row.id}` })
            }}
          />
        )}
      </ChartCard>
    </div>
  )
}
