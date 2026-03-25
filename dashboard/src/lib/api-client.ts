const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8787'

class ApiClient {
  private getToken(): string | null {
    return localStorage.getItem('auth_token')
  }

  private getHeaders(): HeadersInit {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    }
    const token = this.getToken()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
    return headers
  }

  // Backend uses: { success: true, ...data } (spread, no "data" wrapper)
  private extractData<T>(json: Record<string, unknown>): T {
    if (!json.success) {
      throw new Error((json.error as string) || 'Request failed')
    }
    // Remove 'success' key, return rest as T
    const { success: _, ...rest } = json
    return rest as T
  }

  async get<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
    const url = new URL(`${API_BASE_URL}${path}`)

    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== '') {
          url.searchParams.set(key, String(value))
        }
      })
    }

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: this.getHeaders(),
    })

    if (response.status === 401) {
      localStorage.removeItem('auth_token')
      window.location.href = '/login'
      throw new Error('Unauthorized')
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'Request failed' }))
      throw new Error(errorData.error || `HTTP ${response.status}`)
    }

    const json = await response.json()
    return this.extractData<T>(json)
  }

  async post<T>(path: string, body?: unknown): Promise<{ data: T; response: Response }> {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: body ? JSON.stringify(body) : undefined,
    })

    if (response.status === 401) {
      localStorage.removeItem('auth_token')
      window.location.href = '/login'
      throw new Error('Unauthorized')
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'Request failed' }))
      throw new Error(errorData.error || `HTTP ${response.status}`)
    }

    const json = await response.json()
    const data = this.extractData<T>(json)
    return { data, response }
  }

  async getBlob(path: string, params?: Record<string, string | number | undefined>): Promise<Blob> {
    const url = new URL(`${API_BASE_URL}${path}`)

    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== '') {
          url.searchParams.set(key, String(value))
        }
      })
    }

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${this.getToken() || ''}`,
      },
    })

    if (response.status === 401) {
      localStorage.removeItem('auth_token')
      window.location.href = '/login'
      throw new Error('Unauthorized')
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    return response.blob()
  }
}

export const apiClient = new ApiClient()
