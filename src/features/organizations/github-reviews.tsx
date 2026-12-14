import { useState } from 'react'
import { useAuth } from '@clerk/react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useOrganizationApi } from './use-workspaces'

type Results={repository:string;more:boolean;pulls:{number:number;title:string}[]
  reviews:{id:number;user:{login:string}|null;state:string;submitted_at:string|null}[]}

export function GithubReviews({path}:{path:string}){
  const {userId}=useAuth()
  const api=useOrganizationApi()
  const [pull,select]=useState<number>()
  const query=useQuery({queryKey:['github-reviews',userId,path,pull],gcTime:0,retry:false,
    queryFn:()=>api<Results>(path+'/reviews'+(pull?'?pull='+pull:'')),refetchInterval:60000})
  const data=query.isSuccess?query.data:undefined
  return <section className="space-y-3 rounded-xl border p-4 text-sm">
    <header className="flex flex-wrap items-center gap-2">
      <h3 className="mr-auto font-semibold">GitHub reviews {pull&&'#'+pull}</h3>
      {pull&&<Button size="sm" variant="ghost" onClick={()=>select(undefined)}>Open pull requests</Button>}
      <Button size="sm" variant="outline" disabled={query.isFetching} onClick={()=>void query.refetch()}>Sync reviews</Button>
    </header>
    {query.isPending&&<p>Loading reviews…</p>}
    {query.isError&&<p role="alert">{query.error.message}</p>}
    {data&&<>
      <p className="text-muted-foreground">{data.repository} · Read only · Synced {new Date(query.dataUpdatedAt).toLocaleTimeString()}</p>
      {data.pulls.map(row=><button key={row.number} className="control-focus block w-full rounded p-2 text-left wrap-anywhere hover:bg-muted"
        onClick={()=>select(row.number)}>#{row.number} · {row.title}</button>)}
      {data.reviews.map(row=><p key={row.id}>{row.user?.login??'Deleted account'} · {row.state} {row.submitted_at&&new Date(row.submitted_at).toLocaleString()}</p>)}
      {!data.pulls.length&&!data.reviews.length&&<p>{pull?'No submitted reviews.':'No open pull requests.'}</p>}
      {data.more&&<p>Showing the first page only.</p>}
      <a className="text-primary underline" href={'https://github.com/'+data.repository+(pull?'/pull/'+pull:'/pulls')} target="_blank" rel="noreferrer">Open on GitHub</a>
    </>}
  </section>
}
