import { useState } from 'react'
import { Outlet } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { Sidebar } from './sidebar'
import { TopBar } from './top-bar'
import { ErrorBoundary } from '@/components/shared/error-boundary'

export function DashboardShell() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  return (
    <div className="min-h-screen bg-background">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
      />
      <TopBar sidebarCollapsed={sidebarCollapsed} />
      <main
        className={cn(
          'pt-13 transition-[margin-left] duration-200 ease-in-out',
          sidebarCollapsed ? 'ml-14' : 'ml-60'
        )}
      >
        <div className="mx-auto max-w-screen-xl px-6 py-6">
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </div>
      </main>
    </div>
  )
}
