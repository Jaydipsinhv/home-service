import { useState } from 'react'
import { type ColumnDef } from '@tanstack/react-table'
import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useErrors } from '@/hooks/use-errors'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { ChartCard } from '@/components/shared/chart-card'
import { DonutChart } from '@/components/charts/donut-chart'
import { StackedBarChart } from '@/components/charts/stacked-bar-chart'
import { DataTable } from '@/components/shared/data-table'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { Badge } from '@/components/ui/badge'
import { formatNumber, formatPercent, formatDuration, formatDateTime } from '@/lib/utils'
import { PROVIDER_LABELS, SEVERITY_COLORS, CHART_COLORS } from '@/lib/constants'
import { Bug, Users, AlertTriangle, RefreshCw } from 'lucide-react'

interface TopErrorRow {
  provider: string
  errorCode: string
  severity: string
  count: number
  errorMessage: string | null
}

interface AffectedConversationRow {
  sessionId: string
  callHistoryId: number
  callStart: string
  duration: number
  outcome: string
  lastStep: string
  errorCount: number
  providers: string[]
  errorCodes: string[]
  maxSeverity: string
}

export function ErrorsPage() {
  const params = useDashboardParams()
  const [page, setPage] = useState(1)
  const { data, isLoading, error, refetch } = useErrors({ ...params, page, limit: 20 })

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { summary, byProvider, topErrors, trend, affectedConversations, pagination } = data.errors

  const providerData = byProvider.map(item => ({
    ...item,
    label: PROVIDER_LABELS[item.provider] || item.provider,
  }))

  const trendSeries = [
    { key: 'openai', label: 'OpenAI', color: CHART_COLORS.blue },
    { key: 'elevenlabs', label: 'ElevenLabs', color: CHART_COLORS.emerald },
    { key: 'deepgram', label: 'Deepgram', color: CHART_COLORS.violet },
    { key: 'booking', label: 'Booking', color: CHART_COLORS.amber },
    { key: 'system', label: 'System', color: CHART_COLORS.red },
  ]

  const topErrorColumns: ColumnDef<TopErrorRow>[] = [
    {
      accessorKey: 'provider',
      header: 'Provider',
      cell: ({ getValue }) => PROVIDER_LABELS[getValue() as string] || (getValue() as string),
    },
    {
      accessorKey: 'errorCode',
      header: 'Error',
      cell: ({ row }) => {
        const code = row.original.errorCode
        const message = row.original.errorMessage
        return (
          <div className="space-y-0.5">
            <span className="font-mono text-xs">{code}</span>
            {message && (
              <p className="text-xs text-muted-foreground truncate max-w-[300px]" title={message}>
                {message}
              </p>
            )}
          </div>
        )
      },
    },
    {
      accessorKey: 'severity',
      header: 'Severity',
      cell: ({ getValue }) => {
        const severity = getValue() as string
        return (
          <Badge
            variant="outline"
            className="text-xs"
            style={{ borderColor: SEVERITY_COLORS[severity] || '#D4D4D4', color: SEVERITY_COLORS[severity] || '#737373' }}
          >
            {severity}
          </Badge>
        )
      },
    },
    {
      accessorKey: 'count',
      header: 'Count',
      cell: ({ getValue }) => formatNumber(getValue() as number),
    },
  ]

  const conversationColumns: ColumnDef<AffectedConversationRow, unknown>[] = [
    {
      accessorKey: 'sessionId',
      header: 'Session',
      cell: ({ getValue }) => <span className="font-mono text-xs">{(getValue() as string).slice(0, 12)}...</span>,
    },
    {
      accessorKey: 'callStart',
      header: 'Time',
      cell: ({ getValue }) => formatDateTime(getValue() as string),
    },
    {
      accessorKey: 'duration',
      header: 'Duration',
      cell: ({ getValue }) => formatDuration(getValue() as number),
    },
    {
      accessorKey: 'outcome',
      header: 'Outcome',
      cell: ({ getValue }) => (
        <Badge variant="outline" className="text-xs">{getValue() as string}</Badge>
      ),
    },
    {
      accessorKey: 'errorCount',
      header: 'Errors',
      cell: ({ getValue }) => formatNumber(getValue() as number),
    },
    {
      accessorKey: 'maxSeverity',
      header: 'Max Severity',
      cell: ({ getValue }) => {
        const severity = getValue() as string
        return (
          <Badge
            variant="outline"
            className="text-xs"
            style={{ borderColor: SEVERITY_COLORS[severity] || '#D4D4D4', color: SEVERITY_COLORS[severity] || '#737373' }}
          >
            {severity}
          </Badge>
        )
      },
    },
    {
      accessorKey: 'providers',
      header: 'Providers',
      cell: ({ getValue }) => (getValue() as string[]).map(p => PROVIDER_LABELS[p] || p).join(', '),
    },
  ]

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Error Analytics" description="Error tracking across all providers" />

      {/* Summary KPIs */}
      <StatRow>
        <KpiCard title="Total Errors" value={formatNumber(summary.totalErrors)} icon={Bug} />
        <KpiCard title="Affected Conversations" value={formatNumber(summary.affectedConversations)} icon={Users} />
        <KpiCard
          title="Critical + High"
          value={formatNumber(summary.criticalCount + summary.highCount)}
          icon={AlertTriangle}
        />
        <KpiCard title="Recovery Rate" value={formatPercent(summary.recoveryRate)} icon={RefreshCw} />
      </StatRow>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Errors by Provider">
          <DonutChart data={providerData} nameKey="label" valueKey="count" />
        </ChartCard>

        <ChartCard title="Error Trend by Provider">
          <StackedBarChart data={trend} xKey="date" series={trendSeries} />
        </ChartCard>
      </div>

      {/* Top Errors Table */}
      <ChartCard title="Top Errors">
        <DataTable columns={topErrorColumns} data={topErrors as TopErrorRow[]} />
      </ChartCard>

      {/* Affected Conversations Table */}
      <ChartCard title="Affected Conversations">
        <DataTable
          columns={conversationColumns}
          data={affectedConversations}
          pagination={pagination}
          onPageChange={setPage}
          onRowClick={(row) => {
            window.location.href = `/calls/${row.callHistoryId}`
          }}
        />
      </ChartCard>
    </div>
  )
}
