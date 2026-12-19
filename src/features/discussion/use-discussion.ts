import { useAuth } from '@clerk/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@supabase/supabase-js'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import type { DiscussionAction } from '../../../shared/schemas/discussion'
import { createTaskApi, taskErrorMessage } from '@/features/tasks/api/task-api'
import { taskKeys } from '@/features/tasks/api/task-queries'

export function useDiscussion(id: string) {
  const { userId, getToken } = useAuth()
  const api = createTaskApi(getToken)
  const cache = useQueryClient()
  const key = ['discussion', userId, id]
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => api.discussion(id, signal), retry: false, staleTime: 0, gcTime: 0, refetchInterval: 15_000 })
  const token = useRef(getToken)
  useEffect(() => { token.current = getToken }, [getToken])
  const authorized = query.isSuccess
  useEffect(() => {
    const url = import.meta.env.VITE_SUPABASE_URL
    const publishable = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
    if (!authorized || !url || !publishable || !userId) return
    let client: ReturnType<typeof createClient>
    try {
      client = createClient(url, publishable, { accessToken: () => token.current() })
    } catch {
      // Polling still refreshes the discussion when optional Realtime is misconfigured.
      return
    }
    let active = true
    const refresh = () => {
      if (active) void cache.invalidateQueries({ queryKey: ['discussion', userId, id] })
    }
    void client.realtime.setAuth().then(() => {
      if (!active) return
      client.channel('taskflow:ticket:' + id, { config: { private: true } })
        .on('broadcast', { event: 'changed' }, refresh)
        .subscribe(status => { if (status === 'SUBSCRIBED') refresh() })
    }).catch(() => { /* The discussion query continues polling. */ })
    return () => {
      active = false
      void client.removeAllChannels().finally(() => client.realtime.disconnect()).catch(() => {})
    }
  }, [authorized, cache, id, userId])
  const mutation = useMutation({
    mutationFn: (action: DiscussionAction) => api.changeDiscussion(id, action),
    onSettled: async (_result, error, action) => {
      await cache.invalidateQueries({ queryKey: key })
      if (!error && (action.type === 'project' || action.type === 'follow-up')) await cache.invalidateQueries({ queryKey: taskKeys.all })
    },
    onError: e => toast.error(taskErrorMessage(e)),
  })
  return { query, mutation, userId }
}
