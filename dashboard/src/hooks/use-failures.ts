import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, PaginationParams, FailuresData } from '@/types/api'

export function useFailures(params: DashboardParams & PaginationParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.failures(params),
    queryFn: () => apiClient.get<FailuresData>('/dashboard/failures', params as Record<string, string | number>),
    staleTime: 5 * 60_000,
  })
}
