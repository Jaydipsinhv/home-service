import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { type ColumnDef } from '@tanstack/react-table'
import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useJobAnalytics, useRecentJobs } from '@/hooks/use-jobs'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { ChartCard } from '@/components/shared/chart-card'
import { DonutChart } from '@/components/charts/donut-chart'
import { BarChart } from '@/components/charts/bar-chart'
import { StackedBarChart } from '@/components/charts/stacked-bar-chart'
import { DataTable } from '@/components/shared/data-table'
import { ExportButton } from '@/components/shared/export-button'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { Badge } from '@/components/ui/badge'
import { formatPercent, formatNumber, formatDate, formatDateTime } from '@/lib/utils'
import { CHART_COLORS } from '@/lib/constants'
import { Target, ExternalLink, Calendar, XCircle } from 'lucide-react'
import type { RecentJobItem } from '@/types/api'

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function AppointmentsPage() {
  const params = useDashboardParams()
  const navigate = useNavigate()
  const [page, setPage] = useState(1)

  const { data: analyticsData, isLoading: analyticsLoading, error: analyticsError, refetch } = useJobAnalytics(params)
  const { data: recentData, isLoading: recentLoading } = useRecentJobs({ ...params, page, limit: 20 })

  if (analyticsLoading) return <PageSkeleton />
  if (analyticsError) return <ErrorDisplay error={analyticsError} onRetry={() => refetch()} />
  if (!analyticsData) return null

  const { byStatus, conversionRate, topServiceTypes, bookingTrend, bookingLeadDays } = analyticsData.jobs

  const columns: ColumnDef<RecentJobItem, unknown>[] = [
    {
      accessorKey: 'confirmationNumber',
      header: 'Confirmation #',
      cell: ({ getValue }) => <span className="font-mono text-xs">{getValue() as string}</span>,
    },
    {
      accessorKey: 'customerName',
      header: 'Customer',
      cell: ({ getValue }) => <span className="font-medium">{getValue() as string}</span>,
    },
    {
      accessorKey: 'serviceType',
      header: 'Service',
    },
    {
      accessorKey: 'scheduledDate',
      header: 'Date',
      cell: ({ getValue }) => formatDate(getValue() as string),
    },
    {
      accessorKey: 'scheduledTime',
      header: 'Time',
    },
    {
      accessorKey: 'problemDescription',
      header: 'Description',
      cell: ({ getValue }) => {
        const desc = getValue() as string
        return desc ? capitalize(desc) : '—'
      },
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ getValue }) => (
        <Badge variant="outline" className="text-xs">{capitalize(getValue() as string)}</Badge>
      ),
    },
    {
      accessorKey: 'bookedVia',
      header: 'Source',
      cell: ({ getValue }) => (
        <Badge variant="outline" className="text-xs">{getValue() as string}</Badge>
      ),
    },
    {
      accessorKey: 'createdAt',
      header: 'Created',
      cell: ({ getValue }) => formatDateTime(getValue() as string),
    },
    {
      id: 'viewCall',
      header: '',
      cell: ({ row }) => {
        const callId = row.original.callId
        if (!callId) return null
        return (
          <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
        )
      },
    },
  ]

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Jobs" description="Job booking analytics and trends" />

      {/* Key Metrics */}
      <StatRow>
        <KpiCard
          title="Booking Conversion"
          value={formatPercent(conversionRate)}
          subtitle="BOOK-intent calls only"
          icon={Target}
        />
        <KpiCard
          title="Total Jobs"
          value={formatNumber(byStatus.reduce((sum, s) => sum + s.count, 0))}
          icon={Calendar}
        />
        <KpiCard
          title="Failed"
          value={formatNumber(byStatus.find(s => s.status === 'failed')?.count || 0)}
          icon={XCircle}
        />
      </StatRow>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="By Status">
          <DonutChart data={byStatus} nameKey="status" valueKey="count" />
        </ChartCard>

        <ChartCard title="Top Service Types">
          {topServiceTypes.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No service types recorded</p>
          ) : (
            <div className="space-y-2 max-h-[280px] overflow-y-auto">
              {topServiceTypes.map((item: { serviceType: string; count: number }, i: number) => {
                const maxCount = topServiceTypes[0]?.count || 1
                const pct = (item.count / maxCount) * 100
                return (
                  <div key={i} className="group relative rounded-md px-3 py-2">
                    <div
                      className="absolute inset-0 rounded-md bg-emerald-50"
                      style={{ width: `${pct}%` }}
                    />
                    <div className="relative flex items-center justify-between gap-3">
                      <span className="text-sm text-foreground truncate">{capitalize(item.serviceType)}</span>
                      <span className="text-xs font-medium text-muted-foreground tabular-nums shrink-0">{item.count}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </ChartCard>

        <ChartCard title="Booking Trend">
          <StackedBarChart
            data={bookingTrend}
            xKey="date"
            series={[
              { key: 'booked', label: 'Booked', color: CHART_COLORS.emerald },
              { key: 'failed', label: 'Failed', color: CHART_COLORS.red },
            ]}
          />
        </ChartCard>
      </div>

      {/* Booking Lead Time */}
      {bookingLeadDays && bookingLeadDays.length > 0 && (
        <ChartCard title="Booking Lead Time">
          <BarChart
            data={bookingLeadDays}
            xKey="bucket"
            yKey="count"
            color={CHART_COLORS.blue}
          />
        </ChartCard>
      )}

      {/* Recent Jobs Table */}
      <ChartCard
        title="Recent Jobs"
        action={
          <ExportButton
            endpoint="/dashboard/export/jobs"
            params={params as Record<string, string>}
            filename="jobs-export.csv"
          />
        }
      >
        {recentLoading || !recentData ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading jobs...</p>
        ) : (
          <DataTable
            columns={columns}
            data={recentData.jobs}
            pagination={recentData.pagination}
            onPageChange={setPage}
            onRowClick={(row) => {
              if (row.callId) navigate({ to: `/calls/${row.callId}` })
            }}
          />
        )}
      </ChartCard>
    </div>
  )
}
