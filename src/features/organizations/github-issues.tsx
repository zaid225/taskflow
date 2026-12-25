import { useState } from 'react'
import { useAuth } from '@clerk/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useOrganizationApi } from './use-workspaces'

type Issue = {number:number; title:string}
type Results = {repository:string; issues:Issue[]; more:boolean}

export function GithubIssues({path,repo,owner,sources}:{
  path:string;repo:string;owner:boolean;sources:string[]
}) {
  const {userId}=useAuth()
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const [page,setPage]=useState(1)
  const [selected,select]=useState<number>()
  const query=useQuery({
    queryKey:['github-issues',userId,path,repo,page],gcTime:0,retry:false,
    queryFn:async()=>{
      const result=await api<Results>(path+'/issues?page='+page)
      if(result.repository!==repo)throw new Error('Your GitHub connection changed. Refresh the project.')
      return result
    },
  })
  const save=useMutation({
    mutationFn:(issue:Issue)=>api<string>(path+'/issues/import','POST',{...issue,repository:repo,shareWithProject:true}),
    onSuccess:async()=>{
      select(undefined)
      await cache.invalidateQueries({queryKey:['project-work',userId]})
    },
  })
  type Preview={ticket:string;revision:number;state:string;status:string;target:string}
  const sync=useMutation({
    mutationFn:({number,action,preview}:{number:number;action:'preview'|'pull'|'push';preview?:Preview})=>
      api<Preview|null>(path+'/issues/sync','POST',{repository:repo,number,action,
        expected:preview&&{ticket:preview.ticket,revision:preview.revision,state:preview.state}}),
    onSuccess:async data=>{
      if(!data)await Promise.all([cache.invalidateQueries({queryKey:['project-work',userId]}),query.refetch()])
    },
  })
  const rows=query.isSuccess?query.data.issues:[]
  const linkedSources=sources.filter(source=>source.toLowerCase().startsWith(repo.toLowerCase()+'/issues/'))
  return <section className="space-y-2 rounded-lg border p-3">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-medium">Open issues · {repo}</h4>
      <Button size="sm" variant="outline" disabled={query.isFetching||save.isPending}
        onClick={()=>{select(undefined);void query.refetch()}}>Refresh issues</Button>
    </header>
    {owner&&linkedSources.length>0&&<details>
      <summary className="control-focus cursor-pointer">Sync linked issue status</summary>
      <p className="pt-2 text-muted-foreground">Updating GitHub requires the App’s Issues read and write permission.</p>
      <fieldset disabled={sync.isPending} className="flex flex-wrap gap-2 py-2">
        {linkedSources.map(source=>{
          const number=Number(source.split('/').at(-1))
          return <Button key={source} variant="outline" size="sm" onClick={()=>sync.mutate({number,action:'preview'})}>Compare #{number}</Button>
        })}
        {sync.isPending&&<p role="status">Checking issue…</p>}
        {sync.isError&&<p role="alert">{sync.error.message}</p>}
        {sync.isSuccess&&(!sync.data?<p role="status">Sync confirmed.</p>:<div className="w-full space-y-2">
          <p>#{sync.variables.number} · TaskFlow {sync.data.status} · GitHub {sync.data.state}</p>
          {sync.data.state===sync.data.target?'Already aligned':(['pull','push'] as const).map(action=>{
            const preview=sync.data!
            const label=action==='pull'?'Set TaskFlow to '+(preview.state==='open'?'To Do':'Done'):'Set GitHub to '+preview.target
            return <Button key={action} className="mr-2" size="sm" onClick={()=>{
              if(window.confirm(label+' for #'+sync.variables.number+'?'))sync.mutate({action,number:sync.variables.number,preview})
            }}>{label}</Button>
          })}
        </div>)}
      </fieldset>
    </details>}
    {query.isPending&&<p role="status">Loading issues…</p>}
    {query.isError&&<p role="alert">{query.error.message}</p>}
    {query.isSuccess&&!rows.length&&<p>No open issues on this page.</p>}
    {save.isError&&<p role="alert">{save.error.message}</p>}
    {save.isSuccess&&<p role="status">Issue #{save.variables.number} is linked in the project backlog.</p>}
    {rows.map(row=>{
      const source=repo+'/issues/'+row.number
      const linked=sources.some(s=>s.toLowerCase()===source.toLowerCase())
      return <div key={source} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
        <a target="_blank" rel="noreferrer" className="control-focus flex-1 wrap-anywhere hover:underline"
          href={'https://github.com/'+source}>#{row.number} {row.title}</a>
        {linked?<span className="text-muted-foreground">Linked</span>:owner&&
          (selected===row.number?<div className="w-full space-y-2 rounded-lg bg-muted p-3">
            <p>Share the issue title and repository link with everyone in this TaskFlow project? The ticket remains visible after disconnecting GitHub.</p>
            <Button size="sm" disabled={save.isPending} onClick={()=>save.mutate(row)}>{save.isPending?'Importing…':'Confirm import'}</Button>
            <Button size="sm" variant="ghost" disabled={save.isPending} onClick={()=>select(undefined)}>Cancel</Button>
          </div>:<Button size="sm" variant="outline" disabled={save.isPending} onClick={()=>{save.reset();select(row.number)}}>Import issue</Button>)}
      </div>
    })}
    <div className="flex gap-2">
      {page>1&&<Button size="sm" variant="ghost" disabled={save.isPending} onClick={()=>setPage(page-1)}>Previous issues</Button>}
      {query.data?.more&&<Button size="sm" variant="ghost" disabled={save.isPending} onClick={()=>setPage(page+1)}>Next issues</Button>}
    </div>
  </section>
}
