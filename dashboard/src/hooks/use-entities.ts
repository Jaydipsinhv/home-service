import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, EntitiesCompareData } from '@/types/api'

export function useEntities(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.entities(params),
    queryFn: () => apiClient.get<EntitiesCompareData>('/dashboard/entities/compare', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}
