import { useMutation } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import type { LoginResponse, LoginRequest } from '@/types/api'

export function useLogin() {
  return useMutation({
    mutationFn: (credentials: LoginRequest) =>
      apiClient.post<LoginResponse>('/auth/login', credentials),
  })
}
