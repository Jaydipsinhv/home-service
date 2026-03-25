import type { DashboardParams, PaginationParams } from '@/types/api'

export const queryKeys = {
  auth: {
    me: () => ['auth', 'me'] as const,
  },
  dashboard: {
    overview: (params: DashboardParams) => ['dashboard', 'overview', params] as const,
    calls: (params: DashboardParams) => ['dashboard', 'calls', params] as const,
    recentCalls: (params: DashboardParams & PaginationParams) => ['dashboard', 'calls', 'recent', params] as const,
    callDetail: (id: number) => ['dashboard', 'calls', id] as const,
    callTranscript: (id: number) => ['dashboard', 'calls', id, 'transcript'] as const,
    callAudio: (id: number, type: string) => ['dashboard', 'calls', id, 'audio', type] as const,
    jobs: (params: DashboardParams) => ['dashboard', 'jobs', params] as const,
    recentJobs: (params: DashboardParams & PaginationParams) => ['dashboard', 'jobs', 'recent', params] as const,
    funnel: (params: DashboardParams) => ['dashboard', 'funnel', params] as const,
    failures: (params: DashboardParams & PaginationParams) => ['dashboard', 'failures', params] as const,
    costs: (params: DashboardParams) => ['dashboard', 'costs', params] as const,
    quality: (params: DashboardParams) => ['dashboard', 'quality', params] as const,
    errors: (params: DashboardParams & PaginationParams) => ['dashboard', 'errors', params] as const,
    entities: (params: DashboardParams) => ['dashboard', 'entities', params] as const,
    roi: (params: DashboardParams) => ['dashboard', 'roi', params] as const,
    summary: (params: DashboardParams) => ['dashboard', 'summary', params] as const,
    performance: (params: DashboardParams) => ['dashboard', 'performance', params] as const,
  },
} as const
