import ReactECharts from 'echarts-for-react'
import { CHART_COLORS } from '@/lib/constants'

interface GaugeChartProps {
  value: number
  max?: number
  label?: string
  height?: number
  color?: string
}

export function GaugeChart({ value, max = 100, label = '', height = 200, color = CHART_COLORS.blue }: GaugeChartProps) {
  const option = {
    series: [
      {
        type: 'gauge' as const,
        startAngle: 200,
        endAngle: -20,
        min: 0,
        max,
        pointer: { show: false },
        progress: {
          show: true,
          width: 16,
          roundCap: true,
          itemStyle: { color },
        },
        axisLine: {
          lineStyle: {
            width: 16,
            color: [[1, '#E5E5E5']],
          },
          roundCap: true,
        },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        detail: {
          valueAnimation: true,
          fontSize: 28,
          fontWeight: 600,
          fontFamily: 'Inter',
          color: '#171717',
          offsetCenter: [0, '0%'],
          formatter: `{value}${label}`,
        },
        data: [{ value }],
      },
    ],
  }

  return <ReactECharts option={option} style={{ height }} />
}
