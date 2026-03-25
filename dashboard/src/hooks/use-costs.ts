import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, CostAnalyticsData } from '@/types/api'

export function useCosts(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.costs(params),
    queryFn: () => apiClient.get<CostAnalyticsData>('/dashboard/costs', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}
