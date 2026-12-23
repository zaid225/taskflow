import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import type { WorkspaceViews as ViewDirectory, WorkspaceViewCursor } from '../../../shared/schemas/project-view'
import { useOrganizationApi } from './use-workspaces'

export function WorkspaceViews({user,org,filter}:{user:string;org:string;filter:string}){
  const search=filter.trim()
  const [ready,setReady]=useState(search)
  useEffect(()=>{
    const timer=setTimeout(()=>setReady(search),300)
    return ()=>clearTimeout(timer)
  },[search])
  if(search!==ready)return <p role="status">Searching shared views…</p>
  return <ViewPage key={user+':'+org+':'+search} user={user} org={org} search={search}/>
}

function ViewPage({user,org,search}:{user:string;org:string;search:string}){
  const api=useOrganizationApi()
  const [history,setHistory]=useState<WorkspaceViewCursor[]>([])
  const after=history.at(-1)
  const params=new URLSearchParams()
  if(search)params.set('search',search)
  if(after)params.set('after',JSON.stringify(after))
  const query=useQuery({queryKey:['project-work',user,org,'shared-views',search,after??null],
    queryFn:()=>api<ViewDirectory|null>('/'+org+'/views'+(params.size?'?'+params:'')),
    gcTime:0,retry:false,refetchInterval:30000})
  if(query.isSuccess&&!query.data)return <p>Shared views are unavailable in this workspace.</p>
  const rows=query.data?.items??[]
  const next=query.data?.next
  return <section className="space-y-2">
    {query.isPending&&<p role="status">Loading shared views…</p>}
    {query.isError&&<Button variant="outline" onClick={()=>void query.refetch()}>Retry shared views</Button>}
    {query.isSuccess&&!rows.length&&<p className="text-sm text-muted-foreground">
      {after?'No more views on this page.':search?'No matching shared views.':'No shared views yet. Owners can share a view from a project’s issue list.'}
    </p>}
    <ul className="divide-y">
      {rows.map(row=><li key={row.id}>
        <Link className="control-focus block rounded px-2 py-3 hover:bg-muted" to={'?'+new URLSearchParams({project:row.projectId,shared:row.id})}>
          <span className="block font-medium wrap-anywhere">{row.name}</span>
          <span className="text-sm text-muted-foreground wrap-anywhere">{row.project}</span>
        </Link>
      </li>)}
    </ul>
    {(history.length>0||next)&&<nav aria-label="Shared view pages" className="flex items-center gap-3">
      <Button variant="outline" disabled={!history.length||query.isPending} onClick={()=>setHistory(rows=>rows.slice(0,-1))}>Previous</Button>
      <span role="status">Page {history.length+1}</span>
      <Button variant="outline" disabled={!next||query.isPending} onClick={()=>{if(next)setHistory(rows=>[...rows,next])}}>Next</Button>
    </nav>}
  </section>
}
