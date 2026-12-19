import { GithubIssues } from './github-issues'
import { useState } from 'react'
import { useAuth } from '@clerk/react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useOrganizationApi } from './use-workspaces'
import { GithubReviews } from './github-reviews'

type Account={login?:string;repo?:string}
type Choices={options:{id:number;name:string}[];more:boolean}

export function GithubConnection({path,slug,result,owner,sources}:{owner:boolean;sources:string[];path:string;slug:string;result:string|null}){
  const api=useOrganizationApi()
  const {userId}=useAuth()
  const [installation,setInstallation]=useState<number>()
  const [page,setPage]=useState(1)
  const [editing,setEditing]=useState(false)
  const key=['github-account',userId,path]
  const account=useQuery({queryKey:key,gcTime:0,retry:false,refetchInterval:60000,
    queryFn:()=>api<Account>(path+'/account')})
  const {login,repo}=account.data??{}
  const selecting=!!login&&(!repo||editing)
  const list=useQuery({queryKey:[...key,login,installation,page],enabled:selecting,gcTime:0,retry:false,
    queryFn:()=>api<Choices>(path+'/choices?page='+page+(installation?'&installation='+installation:''))})
  function change(id?:number){
    setPage(1)
    setInstallation(id)
  }
  const action=useMutation({mutationFn:async (value:'start'|'disconnect'|number)=>{
    if(value==='start'){
      const {url}=await api<{url:string}>(path+'/start','POST')
      window.location.assign(url)
      return
    }
    if(value==='disconnect')await api(path+'/account','DELETE')
    else await api(path+'/select','POST',{installation,page,id:value})
    change()
    setEditing(false)
    await account.refetch()
  }})
  if(account.isError)return <Button variant="outline" onClick={()=>void account.refetch()}>Retry GitHub connection</Button>
  if(account.isPending)return <p role="status">Checking GitHub connection…</p>
  return <section className="space-y-3 rounded-xl border p-4 text-sm">
    <h3 className="font-semibold">Personal GitHub connection {login&&'· @'+login}</h3>
    <p className="text-muted-foreground">Read GitHub issues and reviews for this project in this browser for up to one hour. Connecting another project replaces this session.</p>
    {result==='failed'&&<p role="alert">GitHub authorization failed. Check your app settings and reconnect.</p>}
    {result==='cancelled'&&<p role="status">GitHub authorization cancelled.</p>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" asChild><a target="_blank" rel="noopener noreferrer" href={'https://github.com/apps/'+slug+'/installations/new'}>Install on GitHub</a></Button>
      <Button disabled={action.isPending} onClick={()=>action.mutate(login?'disconnect':'start')}>{login?'Disconnect here':'Connect GitHub'}</Button>
      {repo&&<Button disabled={action.isPending} variant="outline" onClick={()=>{change();setEditing(!editing)}}>{editing?'Cancel':'Change repository'}</Button>}
    </div>
    {action.isError&&<p role="alert">{action.error.message}</p>}
    {selecting&&<fieldset disabled={action.isPending} className="min-w-0 space-y-2">
      <legend>{installation?'Select a repository':'Choose an installation'}</legend>
      {list.isPending&&<p role="status">Loading…</p>}
      {list.isError&&<Button variant="outline" onClick={()=>void list.refetch()}>Retry loading options</Button>}
      {list.data?.options.length===0&&<p>No access yet. Install the app on your repository, then refresh this page.</p>}
      {list.data?.options.map(row=><button key={row.id} className="control-focus block w-full rounded p-2 text-left wrap-anywhere hover:bg-muted"
        onClick={()=>installation?action.mutate(row.id):change(row.id)}>{row.name}</button>)}
      {installation&&<Button variant="ghost" onClick={()=>change()}>Back to installations</Button>}
      {page>1&&<Button variant="ghost" onClick={()=>setPage(page-1)}>Previous</Button>}
      {list.data?.more&&<Button variant="ghost" onClick={()=>setPage(page+1)}>Next</Button>}
    </fieldset>}
    {repo&&!editing&&<GithubIssues key={login+":"+repo} path={path} repo={repo} owner={owner} sources={sources}/>}
    {repo&&!editing&&<GithubReviews key={repo} path={path} repository={repo}/>}
  </section>
}
