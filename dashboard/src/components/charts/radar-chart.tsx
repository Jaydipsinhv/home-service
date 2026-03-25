import ReactECharts from 'echarts-for-react'
import { CHART_COLORS } from '@/lib/constants'

interface RadarChartProps {
  indicators: Array<{ name: string; max: number }>
  values: number[]
  height?: number
}

export function RadarChart({ indicators, values, height = 280 }: RadarChartProps) {
  const option = {
    radar: {
      indicator: indicators,
      shape: 'circle' as const,
      axisName: {
        color: '#737373',
        fontSize: 11,
      },
      splitArea: {
        areaStyle: {
          color: ['#FAFAFA', '#FFFFFF'],
        },
      },
      splitLine: {
        lineStyle: { color: '#E5E5E5' },
      },
      axisLine: {
        lineStyle: { color: '#E5E5E5' },
      },
    },
    series: [
      {
        type: 'radar' as const,
        data: [
          {
            value: values,
            areaStyle: {
              color: `${CHART_COLORS.blue}20`,
            },
            lineStyle: {
              color: CHART_COLORS.blue,
              width: 2,
            },
            itemStyle: {
              color: CHART_COLORS.blue,
            },
          },
        ],
        animationDuration: 300,
      },
    ],
  }

  return <ReactECharts option={option} style={{ height }} />
}
