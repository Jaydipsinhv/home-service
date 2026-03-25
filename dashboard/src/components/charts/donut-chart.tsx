import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from 'recharts'
import { CHART_COLOR_ARRAY } from '@/lib/constants'

interface DonutChartProps<T> {
  data: T[]
  nameKey: string
  valueKey: string
  colors?: string[]
  height?: number
  innerRadius?: number
  outerRadius?: number
  showLegend?: boolean
}

export function DonutChart<T extends Record<string, unknown>>({
  data,
  nameKey,
  valueKey,
  colors,
  height = 240,
  innerRadius = 60,
  outerRadius = 90,
  showLegend = true,
}: DonutChartProps<T>) {
  const chartColors = colors || CHART_COLOR_ARRAY

  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie
          data={data}
          dataKey={valueKey}
          nameKey={nameKey}
          innerRadius={innerRadius}
          outerRadius={outerRadius}
          paddingAngle={2}
          animationDuration={300}
        >
          {data.map((_, index) => (
            <Cell key={index} fill={chartColors[index % chartColors.length]} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E5E5E5', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}
        />
        {showLegend && (
          <Legend
            wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
            iconSize={8}
            iconType="circle"
          />
        )}
      </PieChart>
    </ResponsiveContainer>
  )
}
