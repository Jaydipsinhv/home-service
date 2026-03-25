import ReactECharts from 'echarts-for-react'
import { CHART_COLORS } from '@/lib/constants'

interface FunnelChartProps {
  data: Array<{ name: string; value: number }>
  height?: number
}

export function FunnelChart({ data, height = 360 }: FunnelChartProps) {
  const option = {
    tooltip: {
      trigger: 'item' as const,
      formatter: '{b}: {c} ({d}%)',
    },
    series: [
      {
        type: 'funnel' as const,
        left: '10%',
        width: '80%',
        top: 20,
        bottom: 20,
        min: 0,
        max: data[0]?.value || 100,
        minSize: '10%',
        maxSize: '100%',
        sort: 'descending' as const,
        gap: 3,
        label: {
          show: true,
          position: 'inside' as const,
          formatter: '{b}\n{c}',
          fontSize: 11,
          color: '#fff',
        },
        itemStyle: {
          borderWidth: 0,
          borderRadius: 4,
        },
        emphasis: {
          label: {
            fontSize: 13,
          },
        },
        data: data.map((item, i) => ({
          ...item,
          itemStyle: {
            color: i === data.length - 1 ? CHART_COLORS.emerald : CHART_COLORS.blue,
            opacity: 1 - (i * 0.08),
          },
        })),
      },
    ],
  }

  return <ReactECharts option={option} style={{ height }} />
}
