import { useState, useCallback, useMemo } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthContext, getStoredAuth, storeAuth, clearAuth } from '@/lib/auth-context'
import { router } from '@/router'
import type { AuthUser } from '@/types/api'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

export function App() {
  const [authState, setAuthState] = useState(() => {
    const { token, user } = getStoredAuth()
    return { token, user }
  })

  const login = useCallback((token: string, user: AuthUser) => {
    storeAuth(token, user)
    setAuthState({ token, user })
  }, [])

  const logout = useCallback(() => {
    clearAuth()
    setAuthState({ token: null, user: null })
    router.navigate({ to: '/login' })
  }, [])

  const authValue = useMemo(() => ({
    user: authState.user,
    token: authState.token,
    isAuthenticated: !!authState.token,
    login,
    logout,
  }), [authState, login, logout])

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <TooltipProvider delayDuration={0}>
          <RouterProvider router={router} />
        </TooltipProvider>
      </AuthContext.Provider>
    </QueryClientProvider>
  )
}
