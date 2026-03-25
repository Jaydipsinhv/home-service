import { ResponsiveContainer, BarChart as RechartsBarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts'
import { CHART_COLORS } from '@/lib/constants'

interface BarChartProps<T> {
  data: T[]
  xKey: string
  yKey: string
  color?: string
  height?: number
  layout?: 'vertical' | 'horizontal'
  formatY?: (value: number) => string
}

export function BarChart<T extends Record<string, unknown>>({
  data,
  xKey,
  yKey,
  color = CHART_COLORS.blue,
  height = 240,
  layout = 'horizontal',
  formatY,
}: BarChartProps<T>) {
  if (layout === 'vertical') {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <RechartsBarChart data={data} layout="vertical" margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" horizontal={false} />
          <XAxis type="number" tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} tickFormatter={formatY} />
          <YAxis type="category" dataKey={xKey} tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} width={160} />
          <Tooltip
            contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}
          />
          <Bar dataKey={yKey} fill={color} radius={[0, 4, 4, 0]} animationDuration={300} />
        </RechartsBarChart>
      </ResponsiveContainer>
    )
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <RechartsBarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} tickFormatter={formatY} />
        <Tooltip
          contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}
        />
        <Bar dataKey={yKey} fill={color} radius={[4, 4, 0, 0]} animationDuration={300} />
      </RechartsBarChart>
    </ResponsiveContainer>
  )
}
