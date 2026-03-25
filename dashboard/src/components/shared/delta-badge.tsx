import { ArrowUp, ArrowDown, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { DeltaMetric } from '@/types/api'

interface DeltaBadgeProps {
  delta: DeltaMetric
  /** For metrics where "down" is good (e.g. cost per call), flip the colors */
  invertColors?: boolean
  className?: string
}

export function DeltaBadge({ delta, invertColors = false, className }: DeltaBadgeProps) {
  const isPositive = delta.direction === 'up'
  const isNegative = delta.direction === 'down'
  const isFlat = delta.direction === 'flat'

  // Determine color: green = good, red = bad
  const isGood = invertColors ? isNegative : isPositive
  const isBad = invertColors ? isPositive : isNegative

  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums',
        isGood && 'bg-emerald-50 text-emerald-600',
        isBad && 'bg-red-50 text-red-600',
        isFlat && 'bg-neutral-100 text-neutral-500',
        className
      )}
    >
      {isPositive && <ArrowUp className="h-3 w-3" />}
      {isNegative && <ArrowDown className="h-3 w-3" />}
      {isFlat && <Minus className="h-3 w-3" />}
      {Math.abs(delta.percentage).toFixed(1)}%
    </span>
  )
}
