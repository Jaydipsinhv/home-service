import { Link, useLocation } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  Phone,
  Calendar,
  Filter,
  Star,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  Bug,
  Building2,
  BarChart3,
  Gauge,
  ChevronsLeft,
  ChevronsRight,
  LogOut,
} from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

interface NavItem {
  label: string
  path: string
  icon: React.ComponentType<{ className?: string }>
}

interface NavSection {
  label?: string
  items: NavItem[]
}

const navigation: NavSection[] = [
  {
    items: [
      { label: 'Overview', path: '/overview', icon: LayoutDashboard },
      { label: 'Calls', path: '/calls', icon: Phone },
      { label: 'Jobs', path: '/jobs', icon: Calendar },
    ],
  },
  {
    label: 'ANALYTICS',
    items: [
      { label: 'Funnel', path: '/funnel', icon: Filter },
      { label: 'Quality', path: '/quality', icon: Star },
      { label: 'Costs', path: '/costs', icon: DollarSign },
      { label: 'ROI', path: '/roi', icon: TrendingUp },
    ],
  },
  {
    label: 'OPERATIONS',
    items: [
      { label: 'Performance', path: '/performance', icon: Gauge },
      { label: 'Failures', path: '/failures', icon: AlertTriangle },
      { label: 'Errors', path: '/errors', icon: Bug },
      { label: 'Entities', path: '/entities', icon: Building2 },
    ],
  },
  {
    label: 'EXECUTIVE',
    items: [
      { label: 'Summary', path: '/summary', icon: BarChart3 },
    ],
  },
]

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const location = useLocation()
  const { user, logout } = useAuth()

  const isActive = (path: string) => {
    if (path === '/overview') return location.pathname === '/' || location.pathname === '/overview'
    return location.pathname.startsWith(path)
  }

  const fullName = user ? `${user.first_name} ${user.last_name}` : ''
  const initials = user
    ? `${user.first_name?.[0] || ''}${user.last_name?.[0] || ''}`.toUpperCase() || '?'
    : '?'

  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-50 flex flex-col bg-neutral-900 transition-[width] duration-200 ease-in-out',
        collapsed ? 'w-14' : 'w-60'
      )}
    >
      {/* Logo */}
      <div className={cn('flex h-13 items-center border-b border-neutral-800 px-4', collapsed && 'justify-center px-0')}>
        {collapsed ? (
          <span className="text-lg font-bold text-white">L</span>
        ) : (
          <span className="text-lg font-semibold text-white tracking-tight">Loqua</span>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2">
        {navigation.map((section, sIdx) => (
          <div key={sIdx} className={cn(sIdx > 0 && 'mt-5')}>
            {section.label && !collapsed && (
              <div className="mb-1.5 px-2 text-[10px] font-medium uppercase tracking-widest text-neutral-500">
                {section.label}
              </div>
            )}
            {section.label && collapsed && (
              <div className="mb-1.5 mx-auto h-px w-6 bg-neutral-700" />
            )}
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(item.path)
                const linkContent = (
                  <Link
                    to={item.path}
                    search={(prev: Record<string, string>) => prev}
                    className={cn(
                      'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors duration-150',
                      active
                        ? 'bg-white/10 text-white'
                        : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-200',
                      collapsed && 'justify-center px-0 py-2'
                    )}
                  >
                    <item.icon className={cn('h-4 w-4 shrink-0', active ? 'text-white' : 'text-neutral-500')} />
                    {!collapsed && <span>{item.label}</span>}
                  </Link>
                )

                if (collapsed) {
                  return (
                    <Tooltip key={item.path} delayDuration={0}>
                      <TooltipTrigger asChild>
                        {linkContent}
                      </TooltipTrigger>
                      <TooltipContent side="right" className="font-medium">
                        {item.label}
                      </TooltipContent>
                    </Tooltip>
                  )
                }

                return <div key={item.path}>{linkContent}</div>
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Collapse toggle */}
      <button
        onClick={onToggle}
        className="flex h-8 items-center justify-center border-t border-neutral-800 text-neutral-500 hover:text-neutral-300 transition-colors"
      >
        {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
      </button>

      {/* User section */}
      <div className={cn('border-t border-neutral-800 p-3', collapsed && 'flex justify-center p-2')}>
        {collapsed ? (
          <Tooltip delayDuration={0}>
            <TooltipTrigger asChild>
              <button onClick={logout} className="group">
                <Avatar className="h-7 w-7">
                  <AvatarFallback className="bg-neutral-700 text-[10px] text-neutral-300 group-hover:bg-neutral-600">
                    {initials}
                  </AvatarFallback>
                </Avatar>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              <p className="font-medium">{fullName}</p>
              <p className="text-xs text-muted-foreground">Click to sign out</p>
            </TooltipContent>
          </Tooltip>
        ) : (
          <div className="flex items-center gap-2.5">
            <Avatar className="h-7 w-7">
              <AvatarFallback className="bg-neutral-700 text-[10px] text-neutral-300">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="truncate text-sm font-medium text-neutral-200">{fullName}</p>
              <p className="truncate text-xs text-neutral-500">{user?.role_name}</p>
            </div>
            <Tooltip delayDuration={0}>
              <TooltipTrigger asChild>
                <button
                  onClick={logout}
                  className="text-neutral-500 hover:text-neutral-300 transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">Sign out</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>
    </aside>
  )
}
