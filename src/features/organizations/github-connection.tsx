import { GithubIssues } from './github-issues'
import { useState } from 'react'
import { useAuth } from '@clerk/react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useOrganizationApi } from './use-workspaces'
import { GithubReviews } from './github-reviews'
import type { GithubSyncActivity } from '../../../shared/schemas/github-sync'

type Account={login?:string;repo?:string}
type Choices={options:{id:number;name:string}[];more:boolean}
type Automatic={available:boolean;binding?:{id:string;repository:string}|null}
const activityLabels:Record<GithubSyncActivity['state'],string>={
  queued:'Waiting for next sync',
  processing:'Processing',
  retrying:'Retry scheduled',
  applied:'Ticket updated',
  ignored:'No change needed',
  conflict:'Blocked by ticket prerequisites',
  failed:'Sync failed',
}

export function GithubConnection({path,slug,result,owner,sources}:{owner:boolean;sources:string[];path:string;slug:string;result:string|null}){
  const api=useOrganizationApi()
  const {userId}=useAuth()
  const [installation,setInstallation]=useState<number>()
  const [page,setPage]=useState(1)
  const [editing,setEditing]=useState(false)
  const [showActivity,setShowActivity]=useState(false)
  const key=['github-account',userId,path]
  const account=useQuery({queryKey:key,gcTime:0,retry:false,refetchInterval:60000,
    queryFn:()=>api<Account>(path+'/account')})
  const {login,repo}=account.data??{}
  const automatic=useQuery({queryKey:[...key,'automatic'],enabled:owner,gcTime:0,retry:false,
    queryFn:()=>api<Automatic>(path+'/automatic')})
  const bindingId=automatic.isSuccess?automatic.data.binding?.id:undefined
  const activity=useQuery({
    queryKey:[...key,'automatic-activity',bindingId],enabled:owner&&!!bindingId&&showActivity,gcTime:0,retry:false,
    queryFn:()=>api<GithubSyncActivity[]>(path+'/automatic/activity'),
  })
  const setAutomatic=useMutation({
    mutationFn:(enable:boolean)=>api(path+'/automatic',enable?'PUT':'DELETE',enable?{confirm:true}:undefined),
    onSuccess:async()=>{
      setShowActivity(false)
      await automatic.refetch()
    },
  })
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
  if(account.isPending)return <p role="status">Checking GitHub connection…</p>
  return <section className="space-y-3 rounded-xl border p-4 text-sm">
    <h3 className="font-semibold">Personal GitHub connection {login&&'· @'+login}</h3>
    <p className="text-muted-foreground">Read GitHub issues and reviews for this project in this browser for up to one hour. Connecting another project replaces this session.</p>
    {result==='failed'&&<p role="alert">GitHub authorization failed. Check your app settings and reconnect.</p>}
    {result==='cancelled'&&<p role="status">GitHub authorization cancelled.</p>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" asChild><a target="_blank" rel="noopener noreferrer" href={'https://github.com/apps/'+slug+'/installations/new'}>Install on GitHub</a></Button>
      {account.isError
        ? <Button variant="outline" onClick={()=>void account.refetch()}>Retry GitHub connection</Button>
        : <Button disabled={action.isPending} onClick={()=>action.mutate('start')}>{login?'Reconnect GitHub':'Connect GitHub'}</Button>}
      {repo&&<Button disabled={action.isPending} variant="outline" onClick={()=>{change();setEditing(!editing)}}>{editing?'Cancel':'Change repository'}</Button>}
      {login&&<Button disabled={action.isPending} variant="ghost" onClick={()=>action.mutate('disconnect')}>Disconnect here</Button>}
    </div>
    {account.isError&&<p role="alert">{account.error.message}</p>}
    {action.isError&&<p role="alert">{action.error.message}</p>}
    {owner&&automatic.isError&&<Button variant="outline" size="sm" onClick={()=>void automatic.refetch()}>Retry automatic sync settings</Button>}
    {automatic.isSuccess&&automatic.data.available&&<section className="space-y-2 rounded-lg border p-3">
      <h4 className="font-medium">Automatic status updates</h4>
      <p className="text-muted-foreground">GitHub can close linked tickets and reopen tickets it closed. Repository access is checked on every update.</p>
      {automatic.data.binding&&<p role="status" className="wrap-anywhere">Enabled for {automatic.data.binding.repository}</p>}
      <div className="flex flex-wrap gap-2">
        {repo&&repo!==automatic.data.binding?.repository&&<Button size="sm" disabled={setAutomatic.isPending||action.isPending}
          onClick={()=>{if(window.confirm('Allow GitHub to update linked tickets in this project from '+repo+'?'))setAutomatic.mutate(true)}}>
          {automatic.data.binding?'Switch automatic sync to selected repository':'Enable automatic sync'}
        </Button>}
        {automatic.data.binding&&<Button size="sm" variant="outline" disabled={setAutomatic.isPending} onClick={()=>setAutomatic.mutate(false)}>Disable automatic sync</Button>}
      </div>
      {bindingId&&<div className="space-y-2 border-t pt-2">
        <div className="flex flex-wrap justify-between gap-2">
          <Button size="sm" variant="ghost" aria-expanded={showActivity} onClick={()=>setShowActivity(!showActivity)}>Sync activity</Button>
          {showActivity&&<Button size="sm" variant="outline" disabled={activity.isFetching} onClick={()=>void activity.refetch()}>Refresh activity</Button>}
        </div>
        {showActivity&&<>
          {activity.isPending&&<p role="status">Loading sync activity…</p>}
          {activity.isError&&<p role="alert">Could not load sync activity. Try refreshing.</p>}
          {activity.isSuccess&&(activity.data.length
            ? <ul aria-label="Recent GitHub deliveries" className="divide-y">{activity.data.map(item=><li key={item.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span>#{item.issue} · {item.action==='closed'?'Closed':'Reopened'}</span>
              <span>{activityLabels[item.state]}</span>
              <time dateTime={item.receivedAt} className="text-xs text-muted-foreground">{new Date(item.receivedAt).toLocaleString()}</time>
            </li>)}</ul>
            : <p className="text-muted-foreground">No issue deliveries for this connection yet.</p>)}
        </>}
      </div>}
      {setAutomatic.isError&&<p role="alert">{setAutomatic.error.message}</p>}
    </section>}
    {selecting&&<fieldset disabled={action.isPending} className="min-w-0 space-y-2">
      <legend>{installation?'Select a repository':'Choose an installation'}</legend>
      {list.isPending&&<p role="status">Loading…</p>}
      {list.isError&&<>
        <p role="alert">{list.error.message}</p>
        <Button variant="outline" disabled={list.isFetching} onClick={()=>void list.refetch()}>Retry loading options</Button>
      </>}
      {list.isSuccess&&list.data.options.length===0&&<div className="space-y-2">
        <p role="status" className="text-muted-foreground">{installation
          ? 'No repositories available on this page. In GitHub, check which repositories this installation can access.'
          : 'No installations available on this page. Install the app on GitHub or check that you authorized the correct account.'}</p>
        <Button type="button" variant="outline" disabled={list.isFetching} onClick={()=>void list.refetch()}>
          {installation?'Refresh repositories':'Refresh installations'}
        </Button>
      </div>}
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
