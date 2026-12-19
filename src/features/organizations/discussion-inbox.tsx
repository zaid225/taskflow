import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bell, BellOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { NotificationSettings } from './notification-settings'
import { alertsEnabled, InboxContext, useInbox, useInboxPreferences } from './use-inbox'
import { useOrganizationApi } from './use-workspaces'

export function DiscussionInbox({self,org,userId}:{self?:string;org:string;userId:string}) {
  const [alerts,setAlerts]=useState(alertsEnabled)
  const [settings,setSettings]=useState(false)
  const [pages,setPages]=useState<string[]>([])
  const [feed,setFeed]=useState('All')
  const [selected,select]=useState<string>()
  const [onlyUnread,filter]=useState(false)
  const scope=userId+':'+org
  const inbox=useContext(InboxContext)
  const {read,setRead,until,setUntil,muted,setMuted}=useInboxPreferences(scope)
  const [later,showLater]=useState(false)
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),30000)
    return ()=>clearInterval(timer)
  },[])
  function snooze(id:string) {
    const next=Object.fromEntries(Object.entries(until).filter(([entry,time])=>entry!==id && time>Date.now()))
    if(!later){
      const tomorrow=new Date()
      tomorrow.setDate(tomorrow.getDate()+1)
      tomorrow.setHours(9,0,0,0)
      next[id]=tomorrow.getTime()
    }
    try {setUntil(next)}
    catch {toast.error('Cannot save snooze on this device.');return}
    select(undefined)
    toast.success(later?'Returned to inbox':'Snoozed until tomorrow at 9 AM on this device')
  }
  const api=useOrganizationApi()
  const query=useInbox(userId,org,inbox.scope!==scope || alerts!==alertsEnabled || !!pages.length,alerts,pages.at(-1))
  const cache=useQueryClient()
  const receipt=useMutation({
    mutationFn:(ids:string[])=>api('/'+org+(alerts?'/notifications/read':'/inbox/read'),'POST',{ids}),
    onSuccess:()=>cache.invalidateQueries({queryKey:['project-work',userId,org,'inbox']}),
    onError:()=>toast.error('Read status saved here only. Retry to sync across devices.'),
  })
  function mark(ids:string[]) {
    const next=[...new Set([...ids,...read])].slice(0,200)
    try {setRead(next)}
    catch {toast.error('Browser storage is unavailable.')}
    receipt.mutate(ids)
  }
  function resetView(next:boolean){
    setAlerts(next)
    setPages([])
    setFeed('All')
    showLater(false)
    filter(false)
    select(undefined)
  }
  if(query.isPending) return <p role="status">Loading inbox…</p>
  if(query.isError) return <div><Button variant="outline" onClick={()=>void query.refetch()}>Retry inbox</Button>
    {alerts && <Button variant="ghost" onClick={()=>resetView(false)}>Open discussions</Button>}</div>
  const unsynced=query.data.filter(entry=>!entry.read && read.includes(entry.id))
  const unread=query.data.filter(entry=>!entry.read && !read.includes(entry.id))
  const visible=(onlyUnread?unread:query.data).filter(entry=>(until[entry.id]>now)===later &&
    (feed==='All'||(feed==='Following'?entry.following:feed==='Mentions'?
      (alerts?entry.kind==='mention':self&&entry.body.includes('@['+self+']')):feed===entry.kind)))
  const current=query.data.find(entry=>entry.id===selected)
  const deferred=query.data.filter(entry=>until[entry.id]>now).length
  return <section className="overflow-hidden rounded-xl border bg-card text-sm">
    {alertsEnabled && <div className="flex flex-wrap items-center gap-2 border-b p-2">
      <Button size="sm" variant={alerts?'secondary':'ghost'} aria-pressed={alerts} onClick={()=>resetView(true)}>Notifications</Button>
      <Button size="sm" variant={!alerts?'secondary':'ghost'} aria-pressed={!alerts} onClick={()=>resetView(false)}>Discussions</Button>
      <Button size="sm" className="ml-auto" variant="outline" aria-expanded={settings} onClick={()=>setSettings(!settings)}>Preferences</Button>
    </div>}
    {settings && <NotificationSettings user={userId} org={org}/>}
    <header className="flex flex-wrap items-center gap-2 border-b p-2">
      {['All','Mentions','Following',...(alerts?['assignment','reply','status','priority','due','comment']:[])].map(name=><Button size="sm" key={name} aria-pressed={feed===name}
        variant={feed===name?'secondary':'ghost'} onClick={()=>{setFeed(name);select(undefined)}} className="capitalize">{name}</Button>)}
      <span className="mr-auto pl-2 text-muted-foreground">{unread.filter(e=>!(until[e.id]>now)).length} unread · {query.data.length} on this page</span>
      <span className="text-xs text-muted-foreground" role="status">{inbox.live && inbox.scope===scope?'Live · polling backup':'Checking every 30s'}</span>
      {inbox.scope===scope && !inbox.live && inbox.reconnect &&
        <Button size="sm" variant="outline" onClick={inbox.reconnect}>Reconnect live updates</Button>}
      <Button size="sm" variant="ghost" title="In-app alerts on this device" onClick={()=>{
        try {setMuted(!muted)} catch {toast.error('Could not save notification preferences.')}
      }}>{muted?<BellOff/>:<Bell/>}{muted?'Unmute alerts':'Mute alerts'}</Button>
      <Button size="sm" variant={later?'secondary':'ghost'} aria-pressed={later} onClick={()=>{showLater(!later);filter(false);select(undefined)}}>Snoozed ({deferred})</Button>
      <Button size="sm" variant={onlyUnread?'secondary':'ghost'} aria-pressed={onlyUnread} onClick={()=>filter(!onlyUnread)}>Unread only</Button>
      {!!unsynced.length && !receipt.isPending && <Button size="sm" variant="ghost" onClick={()=>mark(unsynced.map(e=>e.id))}>Sync read status</Button>}
      <Button size="sm" variant="outline" disabled={!unread.length} onClick={()=>mark(unread.map(e=>e.id))}>{alerts?'Mark page read':'Mark all read'}</Button>
    </header>
    {alerts && (!!pages.length || query.data.length===50) && <nav aria-label="Notification history" className="flex items-center gap-2 border-b px-3 py-1">
      <Button variant="ghost" size="sm" disabled={!pages.length} onClick={()=>{select(undefined);setPages(pages.slice(0,-1))}}>Newer</Button>
      Page {pages.length+1}
      <Button variant="ghost" size="sm" disabled={query.data.length<50} onClick={()=>{select(undefined);setPages([...pages,query.data[49].id])}}>Older</Button>
    </nav>}
    <div className="grid lg:min-h-[60vh] lg:grid-cols-[minmax(17rem,34%)_1fr]">
      <div className="max-h-60 overflow-auto border-b p-2 lg:max-h-[60vh] lg:border-r lg:border-b-0">
        {!visible.length && <p className="p-3 text-muted-foreground">{alerts?'No matching updates on this page.':'No new discussions yet.'}</p>}
        {visible.map(entry=><button key={entry.id} aria-pressed={selected===entry.id}
          onClick={()=>{select(entry.id);if(!entry.read)mark([entry.id])}}
          className="control-focus block w-full space-y-1 rounded-lg p-3 text-left hover:bg-muted aria-pressed:bg-secondary">
          <span className="block truncate text-xs text-muted-foreground">{entry.kind && <span className="font-medium text-primary capitalize">{entry.kind} · </span>}{entry.project} · {new Date(entry.createdAt).toLocaleDateString()}</span>
          <strong className="block truncate font-medium">{!entry.read && !read.includes(entry.id) && <span className="text-primary">Unread · </span>}{entry.title}</strong>
          <span className="line-clamp-2 text-muted-foreground wrap-anywhere">{entry.body}</span>
        </button>)}
      </div>
      <article aria-live="polite" className="min-w-0 space-y-5 p-5 wrap-anywhere lg:p-10">
        {current ? <>
          <p className="text-xs text-muted-foreground">{current.project} / {new Date(current.createdAt).toLocaleString()}</p>
          <h2 className="text-xl font-semibold tracking-tight">{current.title}</h2>
          <p className="leading-relaxed whitespace-pre-wrap">{current.body}</p>
          <Button asChild><Link to={'/organizations/'+org+'?project='+current.projectId+'&issue='+current.itemId}>{alerts?'Open issue':'Open discussion'}</Link></Button>
          <Button variant="ghost" className="ml-1" onClick={()=>snooze(current.id)}>
            {later?'Return to inbox':'Snooze until tomorrow'}
          </Button>
          {until[current.id]>now && <p className="text-xs">Snoozed here until {new Date(until[current.id]).toLocaleString()}</p>}
        </> : <>
          <h2 className="text-lg font-semibold">{query.data.length?'Select an update':'Welcome to your inbox'}</h2>
          <p className="text-muted-foreground">Open an update to see the issue and join the discussion.</p>
          <Button asChild variant="outline"><Link to="?view=work&tab=All+issues">Browse issues</Link></Button>
        </>}
      </article>
    </div>
  </section>
}
