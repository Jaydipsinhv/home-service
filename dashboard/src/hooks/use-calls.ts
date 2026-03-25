import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { queryKeys } from '@/lib/query-keys'
import type { DashboardParams, PaginationParams, CallAnalyticsData, RecentCallsData, CallDetailData, TranscriptData } from '@/types/api'

export function useCallAnalytics(params: DashboardParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.calls(params),
    queryFn: () => apiClient.get<CallAnalyticsData>('/dashboard/calls', params as Record<string, string>),
    staleTime: 5 * 60_000,
  })
}

export function useRecentCalls(params: DashboardParams & PaginationParams) {
  return useQuery({
    queryKey: queryKeys.dashboard.recentCalls(params),
    queryFn: () => apiClient.get<RecentCallsData>('/dashboard/calls/recent', params as Record<string, string | number>),
    staleTime: 2 * 60_000,
  })
}

export function useCallDetail(id: number) {
  return useQuery({
    queryKey: queryKeys.dashboard.callDetail(id),
    queryFn: () => apiClient.get<CallDetailData>(`/dashboard/calls/${id}`),
    staleTime: 10 * 60_000,
    enabled: id > 0,
  })
}

export function useCallTranscript(id: number) {
  return useQuery({
    queryKey: queryKeys.dashboard.callTranscript(id),
    queryFn: () => apiClient.get<TranscriptData>(`/dashboard/calls/${id}/transcript`),
    staleTime: 30 * 60_000,
    enabled: id > 0,
  })
}

export function useCallAudioUrl(id: number, type: 'combined' | 'user' | 'ai') {
  return useQuery({
    queryKey: queryKeys.dashboard.callAudio(id, type),
    queryFn: async () => {
      const blob = await apiClient.getBlob(`/dashboard/calls/${id}/audio`, { type })
      return URL.createObjectURL(blob)
    },
    staleTime: 30 * 60_000,
    enabled: id > 0,
  })
}
