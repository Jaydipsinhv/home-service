import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, FunnelData } from '@/types/api'

export function useFunnel(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.funnel(params),
    queryFn: () => apiClient.get<FunnelData>('/dashboard/funnel', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}
