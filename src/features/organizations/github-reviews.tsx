import { useState } from 'react'
import { useAuth } from '@clerk/react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useOrganizationApi } from './use-workspaces'

type Results={repository:string;more:boolean;pulls:{number:number;title:string}[]
  reviews:{id:number;user:{login:string}|null;state:string;submitted_at:string|null}[]}

export function GithubReviews({path,repository}:{path:string;repository?:string}){
  const {userId}=useAuth()
  const api=useOrganizationApi()
  const [pull,select]=useState<number>()
  const [listPage,setListPage]=useState(1)
  const [reviewPage,setReviewPage]=useState(1)
  const [filter,setFilter]=useState('')
  const page=pull?reviewPage:listPage
  const setPage=pull?setReviewPage:setListPage
  const query=useQuery({queryKey:['github-reviews',userId,path,pull,page,repository],gcTime:0,retry:false,
    queryFn:()=>api<Results>(path+'/reviews?page='+page+(pull?'&pull='+pull:'')),refetchInterval:q=>q.state.status==='error'?false:60000})
  const data=query.isSuccess&&(!repository||repository===query.data.repository)?query.data:undefined
  const term=filter.trim().toLowerCase()
  const pulls=data?.pulls.filter(row=>('#'+row.number+' '+row.title).toLowerCase().includes(term))??[]
  return <section className="space-y-3 rounded-xl border p-4 text-sm">
    <header className="flex flex-wrap items-center gap-2">
      <h3 className="mr-auto font-semibold">GitHub reviews {pull&&'#'+pull}</h3>
      {pull&&<Button size="sm" variant="ghost" onClick={()=>select(undefined)}>Open pull requests</Button>}
      <Button size="sm" variant="outline" disabled={query.isFetching} onClick={()=>void query.refetch()}>Sync reviews</Button>
    </header>
    {query.isPending&&<p>Loading reviews…</p>}
    {query.isError&&page>1&&<Button variant="outline" onClick={()=>setPage(1)}>First page</Button>}
    {query.isError&&<p role="alert">{query.error.message}</p>}
    {data&&<>
      <p className="text-muted-foreground">{data.repository} · Read only · Synced {new Date(query.dataUpdatedAt).toLocaleTimeString()}</p>
      {!pull&&data.pulls.length>0&&<Input type="search" aria-label="Filter pull requests on this page"
        placeholder="Filter by title or #number…" maxLength={120} value={filter} onChange={event=>setFilter(event.target.value)}/>}
      {pulls.map(row=><button key={row.number} className="control-focus block min-h-11 w-full rounded p-2 text-left wrap-anywhere hover:bg-muted"
        onClick={()=>{setReviewPage(1);select(row.number)}}>#{row.number} · {row.title}</button>)}
      {data.reviews.map(row=><p key={row.id}>{row.user?.login??'Deleted account'} · {row.state} {row.submitted_at&&new Date(row.submitted_at).toLocaleString()}</p>)}
      {!data.pulls.length&&!data.reviews.length&&<p>{pull?'No submitted reviews.':'No open pull requests.'}</p>}
      {!pull&&data.pulls.length>0&&!pulls.length&&<p role="status">No matching pull requests on this page.</p>}
      {(page>1||data.more)&&<nav aria-label="GitHub pages" className="flex items-center gap-3">
        <Button size="sm" variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button>
        <span aria-live="polite">Page {page}</span>
        <Button size="sm" variant="outline" disabled={!data.more||page>=1000} onClick={()=>setPage(page+1)}>Next</Button>
      </nav>}
      <a className="text-primary underline" href={'https://github.com/'+data.repository+(pull?'/pull/'+pull:'/pulls')} target="_blank" rel="noreferrer">Open on GitHub</a>
    </>}
  </section>
}

export function GithubReviewSetup({project}:{project:string}){
  return <details className="space-y-3 rounded-xl border bg-card p-4 text-sm">
    <summary className="control-focus cursor-pointer font-medium">Set up private GitHub reviews</summary>
    <p>Everyone with access to this project can see pull request titles, reviewer names and review states. Check membership first.</p>
    <ol className="list-decimal space-y-2 pl-5">
      <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer" className="text-primary underline">Generate a fine-grained token</a> for one repository with read-only Pull requests access.</li>
      <li>Give the Worker administrator this project ID and the repository name. Keep the token in Worker secrets.</li>
    </ol>
    <code className="block rounded-lg bg-muted p-3 select-all wrap-anywhere">GITHUB_REVIEW_PROJECT={project}</code>
    <p className="text-muted-foreground">The Worker supports one private project binding at a time. Setting up a public repository below is independent.</p>
  </details>
}
