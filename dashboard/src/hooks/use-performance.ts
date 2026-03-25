import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, PerformanceData } from '@/types/api'

export function usePerformance(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.performance(params),
    queryFn: () => apiClient.get<PerformanceData>('/dashboard/performance', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}
