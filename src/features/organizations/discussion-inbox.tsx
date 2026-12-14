import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { InboxEntry } from '../../../shared/schemas/project-work'
import { useOrganizationApi } from './use-workspaces'

export function DiscussionInbox({self,org,userId}:{self?:string;org:string;userId:string}) {
  const [feed,setFeed]=useState('All')
  const [selected,select]=useState<string>()
  const [onlyUnread,filter]=useState(false)
  const key='taskflow:inbox:v1:'+userId+':'+org
  const snoozeKey=key+':snoozed'
  const [later,showLater]=useState(false)
  const [now,setNow]=useState(Date.now)
  const [until,setUntil]=useState<Record<string,number>>(()=>{
    try {return z.record(z.uuid(),z.int().positive()).parse(JSON.parse(localStorage.getItem(snoozeKey)??'{}'))}
    catch {return {}}
  })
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
    try {localStorage.setItem(snoozeKey,JSON.stringify(next))}
    catch {toast.error('Cannot save snooze on this device.');return}
    setUntil(next)
    select(undefined)
    toast.success(later?'Returned to inbox':'Snoozed until tomorrow at 9 AM on this device')
  }
  const api=useOrganizationApi()
  const [read,setRead]=useState<string[]>(()=>{
    try {return z.array(z.uuid()).max(200).parse(JSON.parse(localStorage.getItem(key)??'[]'))}
    catch {return []}
  })
  const query=useQuery({queryKey:['project-work',userId,org,'inbox'],queryFn:()=>api<InboxEntry[]>('/'+org+'/inbox'),
    gcTime:0,retry:false,refetchInterval:30000})
  const cache=useQueryClient()
  const receipt=useMutation({
    mutationFn:(ids:string[])=>api('/'+org+'/inbox/read','POST',{ids}),
    onSuccess:()=>cache.invalidateQueries({queryKey:['project-work',userId,org,'inbox']}),
    onError:()=>toast.error('Read status saved here only. Retry to sync across devices.'),
  })
  function mark(ids:string[]) {
    const next=[...new Set([...ids,...read])].slice(0,200)
    setRead(next)
    try {localStorage.setItem(key,JSON.stringify(next))}
    catch {toast.error('Browser storage is unavailable.')}
    receipt.mutate(ids)
  }
  if(query.isPending) return <p role="status">Loading discussions…</p>
  if(query.isError) return <Button variant="outline" onClick={()=>void query.refetch()}>Retry discussions</Button>
  const unsynced=query.data.filter(entry=>!entry.read && read.includes(entry.id))
  const unread=query.data.filter(entry=>!entry.read && !read.includes(entry.id))
  const visible=(onlyUnread?unread:query.data).filter(entry=>(until[entry.id]>now)===later &&
    (feed==='All'||(feed==='Following'?entry.following:self&&entry.body.includes('@['+self+']'))))
  const current=query.data.find(entry=>entry.id===selected)
  const deferred=query.data.filter(entry=>until[entry.id]>now).length
  return <section className="overflow-hidden rounded-xl border bg-card text-sm">
    <header className="flex flex-wrap items-center gap-2 border-b p-2">
      {['All','Mentions','Following'].map(name=><Button size="sm" key={name} aria-pressed={feed===name}
        variant={feed===name?'secondary':'ghost'} onClick={()=>{setFeed(name);select(undefined)}}>{name}</Button>)}
      <span className="mr-auto pl-2 text-muted-foreground">{unread.length} unread · {query.data.length} recent {query.data.length===1?'comment':'comments'}</span>
      <Button size="sm" variant={later?'secondary':'ghost'} aria-pressed={later} onClick={()=>{showLater(!later);filter(false);select(undefined)}}>Snoozed ({deferred})</Button>
      <Button size="sm" variant={onlyUnread?'secondary':'ghost'} aria-pressed={onlyUnread} onClick={()=>filter(!onlyUnread)}>Unread only</Button>
      {!!unsynced.length && !receipt.isPending && <Button size="sm" variant="ghost" onClick={()=>mark(unsynced.map(e=>e.id))}>Sync read status</Button>}
      <Button size="sm" variant="outline" disabled={!unread.length} onClick={()=>mark(unread.map(e=>e.id))}>Mark all read</Button>
    </header>
    <div className="grid lg:min-h-[60vh] lg:grid-cols-[minmax(17rem,34%)_1fr]">
      <div className="max-h-60 overflow-auto border-b p-2 lg:max-h-[60vh] lg:border-r lg:border-b-0">
        {!visible.length && <p className="p-3 text-muted-foreground">No new discussions yet.</p>}
        {visible.map(entry=><button key={entry.id} aria-pressed={selected===entry.id}
          onClick={()=>{select(entry.id);if(!entry.read)mark([entry.id])}}
          className="control-focus block w-full space-y-1 rounded-lg p-3 text-left hover:bg-muted aria-pressed:bg-secondary">
          <span className="block truncate text-xs text-muted-foreground">{entry.project} · {new Date(entry.createdAt).toLocaleDateString()}</span>
          <strong className="block truncate font-medium">{!entry.read && !read.includes(entry.id) && <span className="text-primary">Unread · </span>}{entry.title}</strong>
          <span className="line-clamp-2 text-muted-foreground wrap-anywhere">{entry.body}</span>
        </button>)}
      </div>
      <article aria-live="polite" className="min-w-0 space-y-5 p-5 wrap-anywhere lg:p-10">
        {current ? <>
          <p className="text-xs text-muted-foreground">{current.project} / {new Date(current.createdAt).toLocaleString()}</p>
          <h2 className="text-xl font-semibold tracking-tight">{current.title}</h2>
          <p className="leading-relaxed whitespace-pre-wrap">{current.body}</p>
          <Button asChild><Link to={'/organizations/'+org+'?project='+current.projectId+'&issue='+current.itemId}>Open discussion</Link></Button>
          <Button variant="ghost" className="ml-1" onClick={()=>snooze(current.id)}>
            {later?'Return to inbox':'Snooze until tomorrow'}
          </Button>
          {until[current.id]>now && <p className="text-xs">Snoozed here until {new Date(until[current.id]).toLocaleString()}</p>}
        </> : <>
          <h2 className="text-lg font-semibold">{query.data.length?'Select a discussion':'Welcome to your inbox'}</h2>
          <p className="text-muted-foreground">Read comments from your team here. Open an issue to reply in context.</p>
          <Button asChild variant="outline"><Link to="?view=work&tab=All+issues">Browse issues</Link></Button>
        </>}
      </article>
    </div>
  </section>
}
