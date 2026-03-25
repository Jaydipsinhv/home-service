import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { type ColumnDef } from '@tanstack/react-table'
import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useFailures } from '@/hooks/use-failures'
import { PageHeader } from '@/components/layout/page-header'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { ChartCard } from '@/components/shared/chart-card'
import { DonutChart } from '@/components/charts/donut-chart'
import { BarChart } from '@/components/charts/bar-chart'
import { StackedBarChart } from '@/components/charts/stacked-bar-chart'
import { DataTable } from '@/components/shared/data-table'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { formatNumber, formatPercent, formatDuration, formatDateTime } from '@/lib/utils'
import {
  CALL_TYPE_LABELS,
  CALL_OUTCOME_LABELS,
  CALL_OUTCOME_COLORS,
  END_CALL_REASON_LABELS,
  STEP_LABELS,
  PROVIDER_LABELS,
  SEVERITY_COLORS,
  CHART_COLORS,
} from '@/lib/constants'
import {
  Phone, XCircle, TrendingDown, TrendingUp,
  AlertTriangle, ShieldAlert, Server, ExternalLink,
} from 'lucide-react'

interface FailedCallRow {
  id: number
  callSid: string
  entityName: string
  callType: string
  callStatus: string
  callOutcome: string
  callDuration: number
  callStart: string
  intent: string
  lastStepReached: string
  errorCount: number
  errors: Array<{ category: string; severity: string; message: string }>
}

interface TopErrorRow {
  provider: string
  errorCode: string
  severity: string
  count: number
}

export function FailuresPage() {
  const params = useDashboardParams()
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const { data, isLoading, error, refetch } = useFailures({ ...params, page, limit: 20 })

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const {
    summary, trend, failureByOutcome, failureByStep,
    endCallReasons, errorSummary, errorsByProvider, topErrors,
    byCallType, failedCalls, pagination
  } = data.failures

  // Map labels for charts
  const outcomeData = failureByOutcome.map(item => ({
    ...item,
    label: CALL_OUTCOME_LABELS[item.outcome] || item.outcome,
  }))
  const outcomeColors = failureByOutcome.map(
    item => CALL_OUTCOME_COLORS[item.outcome] || CHART_COLORS.red
  )

  const stepData = failureByStep.map(item => ({
    ...item,
    label: STEP_LABELS[item.step] || item.step,
  }))

  const endReasonData = endCallReasons.map(item => ({
    ...item,
    label: END_CALL_REASON_LABELS[item.reason] || item.reason,
  }))

  const providerData = errorsByProvider.map(item => ({
    ...item,
    label: PROVIDER_LABELS[item.provider] || item.provider,
  }))

  const callTypeData = byCallType.map(item => ({
    ...item,
    label: CALL_TYPE_LABELS[item.type] || item.type,
  }))

  // ─── Failed Calls Table Columns ────────────────────────────────────────────

  const failedCallColumns: ColumnDef<FailedCallRow, unknown>[] = [
    {
      accessorKey: 'entityName',
      header: 'Entity',
      cell: ({ getValue }) => <span className="font-medium">{getValue() as string}</span>,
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
      accessorKey: 'callOutcome',
      header: 'Outcome',
      cell: ({ getValue }) => (
        <Badge variant="outline" className="text-xs">
          {CALL_OUTCOME_LABELS[getValue() as string] || (getValue() as string)}
        </Badge>
      ),
    },
    {
      accessorKey: 'lastStepReached',
      header: 'Last Step',
      cell: ({ getValue }) => STEP_LABELS[getValue() as string] || (getValue() as string),
    },
    {
      accessorKey: 'callDuration',
      header: 'Duration',
      cell: ({ getValue }) => formatDuration(getValue() as number),
    },
    {
      accessorKey: 'errorCount',
      header: 'Errors',
      cell: ({ getValue }) => (
        <span className="font-mono text-xs">{formatNumber(getValue() as number)}</span>
      ),
    },
    {
      accessorKey: 'callStart',
      header: 'Started',
      cell: ({ getValue }) => formatDateTime(getValue() as string),
    },
    {
      id: 'link',
      header: '',
      cell: () => <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />,
    },
  ]

  // ─── Top Errors Table Columns ──────────────────────────────────────────────

  const topErrorColumns: ColumnDef<TopErrorRow, unknown>[] = [
    {
      accessorKey: 'provider',
      header: 'Provider',
      cell: ({ getValue }) => (
        <Badge variant="outline" className="text-xs">
          {PROVIDER_LABELS[getValue() as string] || (getValue() as string)}
        </Badge>
      ),
    },
    {
      accessorKey: 'errorCode',
      header: 'Error Code',
      cell: ({ getValue }) => (
        <span className="font-mono text-xs">{getValue() as string}</span>
      ),
    },
    {
      accessorKey: 'severity',
      header: 'Severity',
      cell: ({ getValue }) => {
        const sev = getValue() as string
        return (
          <Badge
            variant="outline"
            className="text-xs"
            style={{ borderColor: SEVERITY_COLORS[sev], color: SEVERITY_COLORS[sev] }}
          >
            {sev}
          </Badge>
        )
      },
    },
    {
      accessorKey: 'count',
      header: 'Count',
      cell: ({ getValue }) => (
        <span className="font-mono text-xs font-medium">{formatNumber(getValue() as number)}</span>
      ),
    },
  ]

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Failure Analytics" description="Call failure patterns and diagnostics" />

      {/* Summary KPIs — Row 1: Call-level */}
      <StatRow>
        <KpiCard title="Total Calls" value={formatNumber(summary.totalCalls)} icon={Phone} />
        <KpiCard title="Total Failed" value={formatNumber(summary.totalFailed)} icon={XCircle} />
        <KpiCard title="Failure Rate" value={formatPercent(summary.failureRate)} icon={TrendingDown} />
        <KpiCard title="Success Rate" value={formatPercent(summary.successRate)} icon={TrendingUp} />
      </StatRow>

      {/* Summary KPIs — Row 2: Error-level */}
      <StatRow>
        <KpiCard title="Total Errors" value={formatNumber(errorSummary.totalErrors)} icon={AlertTriangle} />
        <KpiCard
          title="Critical + High"
          value={formatNumber(errorSummary.criticalCount + errorSummary.highCount)}
          icon={ShieldAlert}
        />
        <KpiCard title="Affected Calls" value={formatNumber(errorSummary.affectedConversations)} icon={Server} />
        <KpiCard title="Recovery Rate" value={formatPercent(errorSummary.recoveryRate)} icon={TrendingUp} />
      </StatRow>

      {/* Tabs */}
      <Tabs defaultValue="call-failures">
        <TabsList>
          <TabsTrigger value="call-failures">Call Failures</TabsTrigger>
          <TabsTrigger value="error-details">Error Details</TabsTrigger>
        </TabsList>

        {/* ═══ TAB 1: Call Failures ═══ */}
        <TabsContent value="call-failures" className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard title="Success / Failure Trend">
              <StackedBarChart
                data={trend}
                xKey="date"
                series={[
                  { key: 'successful', label: 'Successful', color: CHART_COLORS.emerald },
                  { key: 'failed', label: 'Failed', color: CHART_COLORS.red },
                ]}
              />
            </ChartCard>

            <ChartCard title="Failure by Outcome">
              <DonutChart data={outcomeData} nameKey="label" valueKey="count" colors={outcomeColors} />
            </ChartCard>

            <ChartCard title="Failure by Step">
              {stepData.length > 0 ? (
                <BarChart
                  data={stepData}
                  xKey="label"
                  yKey="count"
                  color={CHART_COLORS.red}
                  layout="vertical"
                />
              ) : (
                <p className="py-12 text-center text-sm text-muted-foreground">No step data available</p>
              )}
            </ChartCard>

            <ChartCard title="End Call Reasons">
              <DonutChart data={endReasonData} nameKey="label" valueKey="count" />
            </ChartCard>
          </div>

          {/* Failed Calls Table */}
          <ChartCard title="Failed Calls">
            <DataTable
              columns={failedCallColumns}
              data={failedCalls}
              pagination={pagination}
              onPageChange={setPage}
              onRowClick={(row) => {
                navigate({ to: `/calls/${row.id}` })
              }}
            />
          </ChartCard>
        </TabsContent>

        {/* ═══ TAB 2: Error Details ═══ */}
        <TabsContent value="error-details" className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard title="Errors by Provider">
              {providerData.length > 0 ? (
                <DonutChart data={providerData} nameKey="label" valueKey="count" />
              ) : (
                <p className="py-12 text-center text-sm text-muted-foreground">No error data available</p>
              )}
            </ChartCard>

            <ChartCard title="Failures by Call Type">
              <BarChart
                data={callTypeData}
                xKey="label"
                yKey="failed"
                color={CHART_COLORS.red}
              />
            </ChartCard>
          </div>

          {/* Error Severity Breakdown */}
          {errorSummary.totalErrors > 0 && (
            <ChartCard title="Error Severity Breakdown">
              <div className="grid grid-cols-2 gap-4 p-2 sm:grid-cols-4">
                {[
                  { label: 'Critical', count: errorSummary.criticalCount, color: SEVERITY_COLORS.critical },
                  { label: 'High', count: errorSummary.highCount, color: SEVERITY_COLORS.high },
                  { label: 'Medium', count: errorSummary.mediumCount, color: SEVERITY_COLORS.medium },
                  { label: 'Low', count: errorSummary.lowCount, color: SEVERITY_COLORS.low },
                ].map(({ label, count, color }) => (
                  <div key={label} className="rounded-lg border p-3 text-center">
                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
                    <div className="mt-1 text-2xl font-semibold tabular-nums" style={{ color }}>{count}</div>
                  </div>
                ))}
              </div>
            </ChartCard>
          )}

          {/* Top Error Codes Table */}
          <ChartCard title="Top Error Codes">
            {topErrors.length > 0 ? (
              <DataTable columns={topErrorColumns} data={topErrors} />
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">No errors recorded yet</p>
            )}
          </ChartCard>
        </TabsContent>
      </Tabs>
    </div>
  )
}
