import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, OverviewData } from '@/types/api'

export function useOverview(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.overview(params),
    queryFn: () => apiClient.get<OverviewData>('/dashboard/overview', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}
