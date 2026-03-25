import { useSearch } from '@tanstack/react-router'
import { DEFAULT_PERIOD } from '@/lib/constants'
import type { DashboardParams } from '@/types/api'

export function useDashboardParams(): DashboardParams {
  const search = useSearch({ strict: false }) as Record<string, string>
  return {
    period: search?.period || DEFAULT_PERIOD,
    startDate: search?.startDate,
    endDate: search?.endDate,
    entityId: search?.entityId,
  }
}
