import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, SummaryData } from '@/types/api'

export function useSummary(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.summary(params),
    queryFn: () => apiClient.get<SummaryData>('/dashboard/summary', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}
