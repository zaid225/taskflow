import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { contentSearch, contentSearchCategories, contentSearchMaxPage, type ContentHits, type ContentSearchCategory } from '../../../shared/schemas/workspace-tools'
import { Button } from '@/components/ui/button'
import { useOrganizationApi } from './use-workspaces'

const categoryLabels:Record<ContentSearchCategory,string>={
  projects:'Projects', work:'Issues and planning', documents:'Documents', descriptions:'Issue descriptions', comments:'Comments',
}

export function WorkspaceSearch(props:{org:string;userId:string;search:string}){
  return <SearchResults key={JSON.stringify([props.userId,props.org,props.search.trim()])} {...props}/>
}

function SearchResults({org,userId,search}:{org:string;userId:string;search:string}){
  const text=search.trim()
  const api=useOrganizationApi()
  const [ready,setReady]=useState('')
  const [category,setCategory]=useState<ContentSearchCategory>()
  const [page,setPage]=useState(1)
  useEffect(()=>{
    const timer=setTimeout(()=>setReady(text),350)
    return ()=>clearTimeout(timer)
  },[text])
  const valid=contentSearch.safeParse({text}).success
  const results=useQuery({
    queryKey:['workspace-content',userId,org,text,category,page],
    queryFn:()=>api<ContentHits>('/'+org+'/search','POST',category?{text,pagination:{category,page}}:{text}),
    enabled:valid && ready===text,retry:false,gcTime:0,refetchInterval:category?false:30000,
  })
  if(!valid)return <p className="text-muted-foreground">Use 2–100 characters to search projects, issues and workspace content.</p>
  const {projects=[],work=[],documents,descriptions,comments=[],more=[]}=results.data??{documents:[],descriptions:[],comments:[]}
  const hits=[
    ...projects.map(p=>({...p,type:'Project',excerpt:'',to:'?project='+p.id})),
    ...work.map(i=>({...i,title:i.issueKey?i.issueKey+' · '+i.title:i.title,type:i.kind==='ticket'?'Issue':i.kind==='sprint'?'Sprint':'Epic',
      excerpt:'',to:'?project='+i.projectId+'&issue='+i.id+'&full=1'})),
    ...documents.map(d=>({...d,type:'Document',to:'?view=documents&doc='+d.id})),
    ...[...descriptions,...comments].map(i=>({...i,type:'commentId' in i?'Comment':'Description',
      to:'?project='+i.projectId+'&issue='+i.id+'&full=1'})),
  ]
  return <section aria-label="Workspace search results" className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <label className="font-medium">Search in{' '}
        <select className="control-focus rounded-md border bg-background px-2 py-1.5" value={category??''}
          onChange={event=>{
            setCategory(contentSearchCategories.find(value=>value===event.target.value))
            setPage(1)
          }}>
          <option value="">All categories</option>
          {contentSearchCategories.map(value=><option key={value} value={value}>{categoryLabels[value]}</option>)}
        </select>
      </label>
    </div>
    {ready!==text||results.isPending ? <p role="status">Searching workspace…</p> :
      results.isError ? <Button variant="outline" onClick={()=>void results.refetch()}>Retry workspace search</Button> :
      <p aria-live="polite" className="text-muted-foreground">
        {hits.length ? `Showing ${hits.length} matches${category?` · Page ${page}`:''}` : 'No matching workspace records on this page.'}
      </p>}
    {!category && more.length>0 && <div className="flex flex-wrap gap-2">
      {more.map(value=><Button key={value} size="sm" variant="outline" onClick={()=>{setCategory(value);setPage(2)}}>
        More {categoryLabels[value].toLowerCase()}
      </Button>)}
    </div>}
    {category && <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={page===1} onClick={()=>setPage(current=>current-1)}>Previous page</Button>
      <Button size="sm" variant="outline" disabled={!more.includes(category)} onClick={()=>setPage(current=>current+1)}>Next page</Button>
      {page===contentSearchMaxPage && <span className="self-center text-muted-foreground">Refine your search to see other matches.</span>}
    </div>}
    <div className="max-h-72 divide-y overflow-auto">
      {hits.map(hit=>{
        const start=hit.excerpt.toLowerCase().indexOf(text.toLowerCase())
        return <Link key={hit.type+('commentId' in hit?hit.commentId:hit.id)}
          to={hit.to} className="control-focus block space-y-1 rounded-md p-2 wrap-anywhere hover:bg-muted">
          <span className="text-xs text-muted-foreground">{hit.type} · </span>{hit.title}
          {hit.excerpt&&<p className="text-muted-foreground">{start<0?hit.excerpt:<>{hit.excerpt.slice(0,start)}
            <mark className="rounded bg-primary/15 text-foreground">{hit.excerpt.slice(start,start+text.length)}</mark>
            {hit.excerpt.slice(start+text.length)}</>}</p>}
        </Link>
      })}
    </div>
  </section>
}
