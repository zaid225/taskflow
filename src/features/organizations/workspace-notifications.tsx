import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { InboxContext, useInbox, useInboxChannel, useInboxPreferences } from './use-inbox'
import { useCurrentWorkspace } from './use-workspaces'

export function WorkspaceNotifications({ children }: { children: ReactNode }) {
  const { userId, current } = useCurrentWorkspace()
  const user = userId ?? ''
  const org = current?.id ?? ''
  const scope = user + ':' + org
  const [connected, setConnected] = useState('')
  const navigate = useNavigate()
  const { read, until, muted } = useInboxPreferences(scope)
  const query = useInbox(user, org, true)
  const [now, setNow] = useState(Date.now)
  const previous = useRef<{scope: string; ids: Set<string>} | null>(null)
  const reconnect = useInboxChannel(user, org, setConnected)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const entries = query.isSuccess ? query.data : undefined
  const unread = (entries ?? []).filter(e => !e.read && !read.includes(e.id) && !(until[e.id] > now))
  useEffect(() => {
    const last = previous.current
    previous.current = entries ? { scope, ids: new Set(entries.map(e => e.id)) } : null
    if (muted || last?.scope !== scope || !entries) return
    const count = unread.filter(e => !last.ids.has(e.id)).length
    if (count) toast(count === 1 ? 'New notification in your inbox' : count + ' new notifications', {
      id: 'workspace-inbox',
      action: { label: 'Open inbox', onClick: () => navigate('/organizations/' + org + '?view=work&tab=Inbox') },
    })
  }, [entries, muted, navigate, org, scope, unread])
  useEffect(() => () => { toast.dismiss('workspace-inbox') }, [scope])
  return <InboxContext.Provider value={{scope, reconnect, live: connected === scope, unread: unread.length}}>
    {children}
  </InboxContext.Provider>
}
