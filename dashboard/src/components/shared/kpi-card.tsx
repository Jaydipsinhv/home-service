import { cn } from '@/lib/utils'
import { DeltaBadge } from './delta-badge'
import type { DeltaMetric } from '@/types/api'

interface KpiCardProps {
  title: string
  value: string | number
  subtitle?: string
  delta?: DeltaMetric
  invertDelta?: boolean
  icon?: React.ComponentType<{ className?: string }>
  className?: string
}

export function KpiCard({ title, value, subtitle, delta, invertDelta, icon: Icon, className }: KpiCardProps) {
  return (
    <div className={cn('rounded-lg border border-border bg-white p-4 transition-colors duration-150 hover:border-neutral-300', className)}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
        {Icon && <Icon className="h-4 w-4 text-muted-foreground" />}
      </div>
      <div className="mt-2 flex items-end gap-2">
        <p className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">{value}</p>
        {delta && <DeltaBadge delta={delta} invertColors={invertDelta} />}
      </div>
      {subtitle && <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>}
    </div>
  )
}
