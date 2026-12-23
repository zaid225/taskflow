import { createContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useAuth } from '@clerk/react'
import { z } from 'zod'
import type { InboxEntry } from '../../../shared/schemas/project-work'
import { useOrganizationApi } from './use-workspaces'

export const alertsEnabled = import.meta.env.VITE_ISSUE_ALERTS_ENABLED === 'true'
export const InboxContext = createContext<{
  scope: string
  live: boolean
  unread: number
  reconnect?: () => void
}>({ scope: '', live: false, unread: 0 })
export const inboxKey = (user: string, org: string) => ['project-work', user, org, 'inbox']

export function useInbox(user: string, org: string, poll: boolean, alerts = alertsEnabled, before?: string) {
  const api = useOrganizationApi()
  return useQuery({
    queryKey: [...inboxKey(user, org), alerts ? 'alerts' : 'comments', before],
    queryFn: () => api<InboxEntry[]>('/' + org + (alerts ? '/notifications' : '/inbox') + (before ? '?before=' + before : '')),
    enabled: !!user && !!org, gcTime: 0, retry: false,
    refetchInterval: poll ? 30000 : false,
  })
}

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify)
  window.addEventListener('inbox-change', notify)
  return () => {
    window.removeEventListener('storage', notify)
    window.removeEventListener('inbox-change', notify)
  }
}

export function usePreference<T>(key: string, schema: z.ZodType<T>, fallback: T) {
  const raw = useSyncExternalStore(subscribe, () => {
    try { return localStorage.getItem(key) } catch { return null }
  }, () => null)
  function save(value: T) {
    localStorage.setItem(key, JSON.stringify(value))
    window.dispatchEvent(new Event('inbox-change'))
  }
  try { return [schema.parse(JSON.parse(raw ?? 'null')), save] as const }
  catch { return [fallback, save] as const }
}

export function useInboxPreferences(scope: string) {
  const key = 'taskflow:inbox:v1:' + scope
  const [read, setRead] = usePreference<string[]>(key, z.array(z.uuid()).max(200), [])
  const [until, setUntil] = usePreference<Record<string,number>>(key + ':snoozed', z.record(z.uuid(), z.int().positive()), {})
  const [muted, setMuted] = usePreference(key + ':muted', z.boolean(), false)
  return { read, setRead, until, setUntil, muted, setMuted }
}

function refreshWorkspace(cache: QueryClient, user: string, org: string, events: Set<string>) {
  // Access removal also uses the original inbox signal.
  const access = events.has('changed') || events.has('directory') ||
    events.has('connected') || events.has('network-reconnect')
  const project = access || events.has('project')
  return cache.invalidateQueries({
    refetchType: 'active',
    predicate: ({queryKey: [family, actor, scope]}) => {
      if (actor !== user) return false
      if (family === 'organizations') return access && (scope === 'list' || scope === org)
      if (family === 'issue-comments' || family === 'workspace-settings' || family === 'audit') {
        return (project || family === 'audit') && typeof scope === 'string' &&
          (scope === '/' + org || scope.startsWith('/' + org + '/'))
      }
      if (scope !== org) return false
      switch (family) {
        case 'documents': return access || events.has('documents')
        case 'rules': return project || events.has('rules')
        case 'teams':
        case 'project-work': return project
        case 'workspace-content': return project || events.has('documents')
        default: return false
      }
    },
  }, { cancelRefetch: !events.has('network-reconnect') })
}

export function useInboxChannel(user: string, org: string, report: (scope: string) => void) {
  const { getToken } = useAuth()
  const token = useRef(getToken)
  useEffect(() => { token.current = getToken }, [getToken])
  const cache = useQueryClient()
  const [attempt, setAttempt] = useState(0)
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  const configured = !!user && !!org && import.meta.env.VITE_WORKSPACE_REALTIME_ENABLED === 'true' &&
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url ?? '') && /^sb_publishable_[\w-]+$/.test(key ?? '')

  useEffect(() => {
    if (!user || !org) return
    let timer: ReturnType<typeof setTimeout> | undefined
    function reconcile() {
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        void refreshWorkspace(cache, user, org, new Set(['network-reconnect']))
      }, 250)
    }
    window.addEventListener('online', reconcile)
    return () => {
      window.removeEventListener('online', reconcile)
      clearTimeout(timer)
    }
  }, [cache, org, user])

  useEffect(() => {
    if (!configured) return
    function reconnect() { setAttempt(value => value + 1) }
    window.addEventListener('online', reconnect)
    let active = true
    let retry: ReturnType<typeof setTimeout> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let disconnect: (() => void) | undefined
    const pending = new Set<string>()
    function refresh(event: string) {
      if (!active) return
      pending.add(event)
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        const events = new Set(pending)
        pending.clear()
        void refreshWorkspace(cache, user, org, events)
      }, 250)
    }
    function connectionStatus(live: boolean) {
      if (!active) return
      report(live ? user + ':' + org : '')
      if (live) {
        clearTimeout(retry)
        retry = undefined
      } else if (!retry) {
        // Give the SDK time to recover before rebuilding the private channel.
        retry = setTimeout(reconnect, 60000)
      }
    }
    async function connect() {
      const { createClient } = await import('@supabase/supabase-js')
      if (!active) return
      const client = createClient(url, key, { accessToken: () => token.current() })
      disconnect = () => { void client.removeAllChannels().finally(() => client.realtime.disconnect()).catch(() => {}) }
      await client.realtime.setAuth()
      if (!active) return
      client.channel('taskflow:inbox:' + org + ':' + user, { config: { private: true } })
        .on('broadcast', { event: '*' }, message => refresh(message.event))
        .subscribe(status => {
          if (!active) return
          connectionStatus(status === 'SUBSCRIBED')
          if (status === 'SUBSCRIBED') refresh('connected')
        })
    }
    retry = setTimeout(reconnect, 60000)
    void connect().catch(() => { connectionStatus(false) })
    return () => {
      active = false
      window.removeEventListener('online', reconnect)
      clearTimeout(retry)
      report('')
      clearTimeout(timer)
      disconnect?.()
    }
  }, [attempt, cache, configured, key, org, report, url, user])
  return configured ? () => setAttempt(value => value + 1) : undefined
}
