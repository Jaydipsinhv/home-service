import { type ColumnDef } from '@tanstack/react-table'
import { useDashboardParams } from '@/hooks/use-dashboard-params'
import { useEntities } from '@/hooks/use-entities'
import { PageHeader } from '@/components/layout/page-header'
import { ChartCard } from '@/components/shared/chart-card'
import { DataTable } from '@/components/shared/data-table'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { formatNumber, formatPercent, formatCurrency, formatDuration } from '@/lib/utils'
import type { EntityComparisonItem } from '@/types/api'

export function EntitiesPage() {
  const params = useDashboardParams()
  const { data, isLoading, error, refetch } = useEntities(params)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { entities } = data

  // Find best/worst per numeric column for conditional formatting
  const safeMax = (arr: number[]) => arr.length > 0 ? Math.max(...arr) : 0
  const safeMin = (arr: number[]) => arr.length > 0 ? Math.min(...arr) : 0

  const metrics = {
    totalCalls: entities.map(e => e.totalCalls),
    conversionRate: entities.map(e => e.conversionRate),
    costPerCall: entities.map(e => e.costPerCall),
    costPerBooking: entities.map(e => e.costPerBooking),
    errorRate: entities.map(e => e.errorRate),
    escalationRate: entities.map(e => e.escalationRate),
    failureRate: entities.map(e => e.failureRate),
  }

  const best = {
    totalCalls: safeMax(metrics.totalCalls),
    conversionRate: safeMax(metrics.conversionRate),
    costPerCall: safeMin(metrics.costPerCall),
    costPerBooking: safeMin(metrics.costPerBooking),
    errorRate: safeMin(metrics.errorRate),
    escalationRate: safeMin(metrics.escalationRate),
    failureRate: safeMin(metrics.failureRate),
  }

  const worst = {
    totalCalls: safeMin(metrics.totalCalls),
    conversionRate: safeMin(metrics.conversionRate),
    costPerCall: safeMax(metrics.costPerCall),
    costPerBooking: safeMax(metrics.costPerBooking),
    errorRate: safeMax(metrics.errorRate),
    escalationRate: safeMax(metrics.escalationRate),
    failureRate: safeMax(metrics.failureRate),
  }

  function conditionalColor(value: number, bestVal: number, worstVal: number): string {
    if (entities.length <= 1) return ''
    if (value === bestVal) return 'text-emerald-600'
    if (value === worstVal) return 'text-red-500'
    return ''
  }

  const columns: ColumnDef<EntityComparisonItem, unknown>[] = [
    {
      accessorKey: 'entityName',
      header: 'Entity',
      cell: ({ getValue }) => <span className="font-medium">{getValue() as string}</span>,
    },
    {
      accessorKey: 'entityType',
      header: 'Type',
    },
    {
      accessorKey: 'totalCalls',
      header: 'Calls',
      cell: ({ getValue }) => {
        const v = getValue() as number
        return <span className={conditionalColor(v, best.totalCalls, worst.totalCalls)}>{formatNumber(v)}</span>
      },
    },
    {
      accessorKey: 'completedCalls',
      header: 'Completed',
      cell: ({ getValue }) => formatNumber(getValue() as number),
    },
    {
      accessorKey: 'bookedCalls',
      header: 'Booked',
      cell: ({ getValue }) => formatNumber(getValue() as number),
    },
    {
      accessorKey: 'conversionRate',
      header: 'Conv. Rate',
      cell: ({ getValue }) => {
        const v = getValue() as number
        return <span className={conditionalColor(v, best.conversionRate, worst.conversionRate)}>{formatPercent(v)}</span>
      },
    },
    {
      accessorKey: 'avgDurationSeconds',
      header: 'Avg Duration',
      cell: ({ getValue }) => formatDuration(getValue() as number),
    },
    {
      accessorKey: 'totalCost',
      header: 'Total Cost',
      cell: ({ getValue }) => formatCurrency(getValue() as number),
    },
    {
      accessorKey: 'costPerCall',
      header: 'Cost / Call',
      cell: ({ getValue }) => {
        const v = getValue() as number
        return <span className={conditionalColor(v, best.costPerCall, worst.costPerCall)}>{formatCurrency(v)}</span>
      },
    },
    {
      accessorKey: 'costPerBooking',
      header: 'Cost / Booking',
      cell: ({ getValue }) => {
        const v = getValue() as number
        return <span className={conditionalColor(v, best.costPerBooking, worst.costPerBooking)}>{formatCurrency(v)}</span>
      },
    },
    {
      accessorKey: 'errorRate',
      header: 'Error Rate',
      cell: ({ getValue }) => {
        const v = getValue() as number
        return <span className={conditionalColor(v, best.errorRate, worst.errorRate)}>{formatPercent(v)}</span>
      },
    },
    {
      accessorKey: 'escalationRate',
      header: 'Esc. Rate',
      cell: ({ getValue }) => {
        const v = getValue() as number
        return <span className={conditionalColor(v, best.escalationRate, worst.escalationRate)}>{formatPercent(v)}</span>
      },
    },
    {
      accessorKey: 'failureRate',
      header: 'Failure Rate',
      cell: ({ getValue }) => {
        const v = getValue() as number
        return <span className={conditionalColor(v, best.failureRate, worst.failureRate)}>{formatPercent(v)}</span>
      },
    },
  ]

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader title="Entity Comparison" description="Performance comparison across all entities" />

      <ChartCard title="Entity Metrics" subtitle={`${formatNumber(entities.length)} entities`}>
        <DataTable columns={columns} data={entities} />
      </ChartCard>
    </div>
  )
}
