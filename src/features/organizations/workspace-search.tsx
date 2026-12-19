import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Box, FileText } from 'lucide-react'
import { contentSearch, type ContentHits, type DocumentSummary } from '../../../shared/schemas/workspace-tools'
import { Button } from '@/components/ui/button'
import { useOrganizationApi, useProjects } from './use-workspaces'

export function WorkspaceSearch({org,userId,search}:{org:string;userId:string;search:string}){
  const api=useOrganizationApi()
  const projects=useProjects(org)
  const docs=useQuery({queryKey:['documents',userId,org],queryFn:()=>api<DocumentSummary[]>('/'+org+'/documents'),retry:false,gcTime:0})
  const needle=search.trim().toLowerCase()
  const found=[
    ...(projects.isSuccess?projects.data:[]).map(p=>({title:p.name,to:'?project='+p.id,Icon:Box})),
    ...(docs.isSuccess?docs.data:[]).map(d=>({title:d.title,to:'?view=documents&doc='+d.id,Icon:FileText})),
  ].filter(row=>row.title.toLowerCase().includes(needle))
  return <section className="grid gap-2 text-sm">
    <h3 className="font-medium">Projects and documents</h3>
    {projects.isError && <Button onClick={()=>void projects.refetch()}>Retry projects</Button>}
    {docs.isError && <Button onClick={()=>void docs.refetch()}>Retry documents</Button>}
    {(projects.isPending||docs.isPending)?<p role="status">Searching…</p>:!found.length && <p>No matching titles.</p>}
    <div className="max-h-64 overflow-auto">{found.map(({title,to,Icon})=>
      <Link key={to} className="control-focus flex items-center gap-2 rounded-md p-2 wrap-anywhere hover:bg-muted" to={to}>
        <Icon className="size-4 shrink-0 text-muted-foreground"/>{title}
      </Link>)}</div>
    <ContentSearch org={org} userId={userId} text={search.trim()}/>
    <h3 className="font-medium">Issues, sprints and epics</h3>
  </section>
}

function ContentSearch({org,userId,text}:{org:string;userId:string;text:string}){
  const api=useOrganizationApi()
  const [ready,setReady]=useState('')
  useEffect(()=>{
    const timer=setTimeout(()=>setReady(text),350)
    return ()=>clearTimeout(timer)
  },[text])
  const valid=contentSearch.safeParse({text}).success
  const results=useQuery({
    queryKey:['workspace-content',userId,org,text],
    queryFn:()=>api<ContentHits>('/'+org+'/search','POST',{text}),
    enabled:valid && ready===text,retry:false,gcTime:0,refetchInterval:30000,
  })
  if(!valid)return <p className="text-muted-foreground">Use 2–100 characters to search inside documents, descriptions and comments.</p>
  if(ready!==text||results.isPending)return <p role="status">Searching content…</p>
  if(results.isError)return <Button variant="outline" onClick={()=>void results.refetch()}>Retry content search</Button>
  const {documents,descriptions,comments}=results.data
  const hits=[
    ...documents.map(d=>({...d,type:'Document',to:'?view=documents&doc='+d.id})),
    ...[...descriptions,...comments].map(i=>({...i,type:'commentId' in i?'Comment':'Description',
      to:'?project='+i.projectId+'&issue='+i.id+'&full=1'})),
  ]
  return <section aria-label="Content matches" className="space-y-2">
    <h3 className="font-medium" aria-live="polite">Content matches · {hits.length}</h3>
    {Math.max(documents.length,descriptions.length,comments.length)===20 &&
      <p className="text-muted-foreground">Showing up to 20 per category. Narrow the search for more specific results.</p>}
    <div className="max-h-72 divide-y overflow-auto">
      {hits.map(hit=>{
        const start=hit.excerpt.toLowerCase().indexOf(text.toLowerCase())
        return <Link key={hit.type+('commentId' in hit?hit.commentId:hit.id)}
          to={hit.to} className="control-focus block space-y-1 rounded-md p-2 wrap-anywhere hover:bg-muted">
          <span className="text-xs text-muted-foreground">{hit.type} · </span>{hit.title}
          <p className="text-muted-foreground">{start<0?hit.excerpt:<>{hit.excerpt.slice(0,start)}
            <mark className="rounded bg-primary/15 text-foreground">{hit.excerpt.slice(start,start+text.length)}</mark>
            {hit.excerpt.slice(start+text.length)}</>}</p>
        </Link>
      })}
    </div>
  </section>
}
