import { useAuth } from '@clerk/react'
import { useQuery } from '@tanstack/react-query'
import type { Organization } from '../../../shared/schemas/organizations'
import type { OrgProject } from '../../../shared/schemas/project-work'

export type Workspace = Organization & { ownerId: string }

export function useOrganizationApi() {
  const { getToken } = useAuth()
  return async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const token = await getToken()
    if (!token) throw new Error('Sign in to continue.')
    const res = await fetch('/api/v1/organizations' + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) {
      const error = await res.json().catch(() => null)
      throw new Error(error?.error?.message ?? 'Could not access this workspace.')
    }
    if (res.status === 204) return undefined as T
    return (await res.json()).data
  }
}

export function useWorkspaces() {
  const { userId } = useAuth()
  const api = useOrganizationApi()
  return useQuery({
    queryKey: ['organizations', userId, 'list'],
    queryFn: async () => {
      const existing = await api<Workspace[]>('')
      if (existing.some(org => org.ownerId === userId)) return existing
      return api<Workspace[]>('/bootstrap', 'POST')
    },
    enabled: !!userId, retry: false, staleTime: 10_000, refetchInterval: 30_000,
  })
}

export function useProjects(org?: string) {
  const { userId } = useAuth()
  const api = useOrganizationApi()
  return useQuery({
    queryKey: ['project-work', userId, org, 'list'],
    queryFn: () => api<OrgProject[]>('/' + org + '/projects'),
    enabled: !!org, retry: false, staleTime: 5_000, gcTime: 0, refetchInterval: 15_000,
  })
}
