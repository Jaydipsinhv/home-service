import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, PaginationParams, ErrorAnalyticsData } from '@/types/api'

export function useErrors(params: DashboardParams & PaginationParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.errors(params),
    queryFn: () => apiClient.get<ErrorAnalyticsData>('/dashboard/errors', params as Record<string, string | number>),
    staleTime: 5 * 60_000,
  })
}
