import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, PaginationParams, JobAnalyticsData, RecentJobsData } from '@/types/api'

export function useJobAnalytics(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.jobs(params),
    queryFn: () => apiClient.get<JobAnalyticsData>('/dashboard/jobs', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}

export function useRecentJobs(params: DashboardParams & PaginationParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.recentJobs(params),
    queryFn: () => apiClient.get<RecentJobsData>('/dashboard/jobs/recent', params as Record<string, string | number>),
    staleTime: 2 * 60_000,
  })
}
