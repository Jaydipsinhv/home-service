import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts'
import { CHART_COLOR_ARRAY } from '@/lib/constants'

interface SeriesConfig {
  key: string
  label: string
  color?: string
}

interface StackedBarChartProps<T> {
  data: T[]
  xKey: string
  series: SeriesConfig[]
  height?: number
  formatX?: (value: string) => string
}

export function StackedBarChart<T extends Record<string, unknown>>({
  data,
  xKey,
  series,
  height = 240,
  formatX,
}: StackedBarChartProps<T>) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} tickFormatter={formatX} />
        <YAxis tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} />
        <Tooltip
          contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}
        />
        <Legend
          wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
          iconSize={8}
          iconType="circle"
        />
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            stackId="stack"
            fill={s.color || CHART_COLOR_ARRAY[i % CHART_COLOR_ARRAY.length]}
            radius={i === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
            animationDuration={300}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}
