import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, QualityMetricsData } from '@/types/api'

export function useQuality(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.quality(params),
    queryFn: () => apiClient.get<QualityMetricsData>('/dashboard/quality', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}
