import { ResponsiveContainer, AreaChart as RechartsAreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts'
import { CHART_COLORS } from '@/lib/constants'

interface AreaChartProps<T> {
  data: T[]
  xKey: string
  yKey: string
  color?: string
  height?: number
  formatY?: (value: number) => string
  formatX?: (value: string) => string
}

export function AreaChart<T extends Record<string, unknown>>({
  data,
  xKey,
  yKey,
  color = CHART_COLORS.blue,
  height = 240,
  formatY,
  formatX,
}: AreaChartProps<T>) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <RechartsAreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
        <defs>
          <linearGradient id={`gradient-${yKey}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.15} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" vertical={false} />
        <XAxis
          dataKey={xKey}
          tick={{ fontSize: 11, fill: '#737373' }}
          tickLine={false}
          axisLine={false}
          tickFormatter={formatX}
        />
        <YAxis
          tick={{ fontSize: 11, fill: '#737373' }}
          tickLine={false}
          axisLine={false}
          tickFormatter={formatY}
        />
        <Tooltip
          contentStyle={{
            fontSize: 12,
            borderRadius: 8,
            border: '1px solid #E5E5E5',
            boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
          }}
        />
        <Area
          type="monotone"
          dataKey={yKey}
          stroke={color}
          strokeWidth={2}
          fill={`url(#gradient-${yKey})`}
          animationDuration={300}
        />
      </RechartsAreaChart>
    </ResponsiveContainer>
  )
}
