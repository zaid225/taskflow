import { useMatch } from 'react-router'
import { useAuth } from '@clerk/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Space, Organization } from '../../../shared/schemas/organizations'
import type { OrgProject } from '../../../shared/schemas/project-work'

export type Workspace = Organization & { ownerId: string }

export class WorkspaceApiError extends Error {
  readonly code?:string
  readonly status?:number

  constructor(message:string,code?:string,status?:number){
    super(message)
    this.name='WorkspaceApiError'
    this.code=code
    this.status=status
  }
}

export function isTemporaryWorkspaceError(error:unknown) {
  return error instanceof TypeError ||
    (error instanceof WorkspaceApiError && error.status !== undefined && (error.status === 429 || error.status >= 500))
}

export function useOrganizationApi() {
  const { getToken } = useAuth()
  return async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const token = await getToken()
    if (!token) throw new WorkspaceApiError('Sign in to continue.',undefined,401)
    const res = await fetch('/api/v1/organizations' + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) {
      const error = await res.json().catch(() => null)
      throw new WorkspaceApiError(error?.error?.message ?? 'Could not access this workspace.',error?.error?.code,res.status)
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
  const cache = useQueryClient()
  const queryKey = ['project-work', userId, org, 'list']
  return useQuery({
    queryKey,
    queryFn: async ({signal}) => {
      try {
        return await api<OrgProject[]>('/' + org + '/projects')
      } catch (error) {
        if (!signal.aborted && !isTemporaryWorkspaceError(error)) cache.setQueryData(queryKey,[])
        throw error
      }
    },
    enabled: !!org, retry: false, staleTime: 5_000, gcTime: 0, refetchInterval: 15_000,
  })
}

export function remembered(key: string) {
  try { return sessionStorage.getItem(key) } catch { return null }
}

export function useCurrentWorkspace() {
  const { userId } = useAuth()
  const match = useMatch('/organizations/:orgId')
  const list = useWorkspaces()
  const orgs = list.isSuccess ? list.data : []
  const preference = 'taskflow:workspace:v1:' + userId
  const current = match ? orgs.find(org => org.id === match.params.orgId)
    : orgs.find(org => org.id === remembered(preference)) ?? orgs.find(org => org.ownerId === userId)
  return { userId, match, list, orgs, preference, current }
}

export function useSpaces(org?:string,user?:string|null){
  const api=useOrganizationApi()
  return useQuery({queryKey:['project-work',user,org,'spaces'],enabled:!!org&&!!user,
    queryFn:()=>api<Space[]|null>('/'+org+'/spaces'),gcTime:0,retry:false,refetchInterval:30000})
}
