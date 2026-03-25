import { useNavigate, useSearch } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { PERIOD_OPTIONS, DEFAULT_PERIOD } from '@/lib/constants'

interface TopBarProps {
  sidebarCollapsed: boolean
}

export function TopBar({ sidebarCollapsed }: TopBarProps) {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as Record<string, string>
  const currentPeriod = search?.period || DEFAULT_PERIOD

  const handlePeriodChange = (period: string) => {
    navigate({
      search: (prev: Record<string, string>) => ({ ...prev, period }) as never,
    })
  }

  return (
    <header
      className={cn(
        'fixed top-0 right-0 z-40 flex h-13 items-center gap-4 border-b border-border bg-white px-6 transition-[left] duration-200 ease-in-out',
        sidebarCollapsed ? 'left-14' : 'left-60'
      )}
    >
      {/* Period selector */}
      <div className="flex items-center gap-1">
        {PERIOD_OPTIONS.map((option) => (
          <button
            key={option.value}
            onClick={() => handlePeriodChange(option.value)}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150',
              currentPeriod === option.value
                ? 'bg-neutral-900 text-white'
                : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700'
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {/* Spacer */}
      <div className="flex-1" />
    </header>
  )
}
