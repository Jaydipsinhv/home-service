import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, ROIData } from '@/types/api'

export function useROI(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.roi(params),
    queryFn: () => apiClient.get<ROIData>('/dashboard/roi', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}
