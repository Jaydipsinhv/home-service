import { createRouter, createRoute, createRootRoute, redirect, Outlet } from '@tanstack/react-router'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import { LoginPage } from '@/pages/login'
import { OverviewPage } from '@/pages/overview'
import { SummaryPage } from '@/pages/summary'
import { CallAnalyticsPage } from '@/pages/calls/index'
import { CallDetailPage } from '@/pages/calls/detail'
import { AppointmentsPage as JobsPage } from '@/pages/appointments'
import { FunnelPage } from '@/pages/funnel'
import { QualityPage } from '@/pages/quality'
import { CostsPage } from '@/pages/costs'
import { ROIPage } from '@/pages/roi'
import { FailuresPage } from '@/pages/failures'
import { ErrorsPage } from '@/pages/errors'
import { EntitiesPage } from '@/pages/entities'
import { PerformancePage } from '@/pages/performance'
import { getStoredAuth } from '@/lib/auth-context'

// Root route
const rootRoute = createRootRoute({
  component: Outlet,
})

// Auth guard: redirect to login if not authenticated
function requireAuth() {
  const { token } = getStoredAuth()
  if (!token) {
    throw redirect({ to: '/login' })
  }
}

// Login route (public)
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
  beforeLoad: () => {
    const { token } = getStoredAuth()
    if (token) {
      throw redirect({ to: '/overview' })
    }
  },
})

// Dashboard layout route (protected)
const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'dashboard',
  component: DashboardShell,
  beforeLoad: requireAuth,
})

// Redirect / to /overview
const indexRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/overview' })
  },
})

// Dashboard pages
const overviewRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/overview',
  component: OverviewPage,
})

const callsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/calls',
  component: CallAnalyticsPage,
})

const callDetailRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/calls/$id',
  component: () => {
    const { id } = callDetailRoute.useParams()
    return <CallDetailPage id={Number(id)} />
  },
})

const jobsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/jobs',
  component: JobsPage,
})

const funnelRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/funnel',
  component: FunnelPage,
})

const qualityRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/quality',
  component: QualityPage,
})

const costsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/costs',
  component: CostsPage,
})

const roiRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/roi',
  component: ROIPage,
})

const failuresRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/failures',
  component: FailuresPage,
})

const errorsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/errors',
  component: ErrorsPage,
})

const entitiesRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/entities',
  component: EntitiesPage,
})

const performanceRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/performance',
  component: PerformancePage,
})

const summaryRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/summary',
  component: SummaryPage,
})

// Build route tree
const routeTree = rootRoute.addChildren([
  loginRoute,
  dashboardRoute.addChildren([
    indexRoute,
    overviewRoute,
    callsRoute,
    callDetailRoute,
    jobsRoute,
    funnelRoute,
    qualityRoute,
    costsRoute,
    roiRoute,
    performanceRoute,
    failuresRoute,
    errorsRoute,
    entitiesRoute,
    summaryRoute,
  ]),
])

// Create router
export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
})

// Register router types
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
