import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { recordStates, type InitiativeDirectory } from '../../../shared/schemas/project-record'
import { useOrganizationApi } from './use-workspaces'

export function WorkspaceInitiatives({org,userId}:{org:string;userId:string}) {
  const api=useOrganizationApi()
  const [input,setInput]=useState('')
  const [search,setSearch]=useState('')
  const [state,setState]=useState('')
  const [history,setHistory]=useState<string[]>([])
  const after=history.at(-1)
  const params=new URLSearchParams()
  if(search)params.set('search',search)
  if(state)params.set('state',state)
  if(after)params.set('after',after)
  const query=useQuery({
    queryKey:['project-work',userId,org,'initiatives',search,state,after],
    queryFn:()=>api<InitiativeDirectory>('/'+org+'/initiatives'+(params.size?'?'+params:'')),
    gcTime:0,retry:false,refetchInterval:30000,
  })
  return <section aria-label="Workspace initiatives" className="grid gap-4">
    <h2 className="text-lg font-semibold">Initiatives across projects</h2>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event=>{
      event.preventDefault()
      setSearch(input.trim())
      setHistory([])
    }}>
      <label className="grid min-w-40 flex-1 gap-1.5 text-sm">Find an initiative
        <Input type="search" value={input} maxLength={120} placeholder="Initiative or project name…" onChange={event=>setInput(event.target.value)}/>
      </label>
      <label className="grid gap-1.5 text-sm">Initiative status
        <TaskSelect value={state} onChange={event=>{setState(event.target.value);setHistory([])}}>
          <option value="">All statuses</option>
          {recordStates.Initiative.map(value=><option key={value}>{value}</option>)}
        </TaskSelect>
      </label>
      <Button type="submit" variant="outline">Search initiatives</Button>
      {(input||search||state) && <Button type="button" variant="ghost" onClick={()=>{
        setInput('');setSearch('');setState('');setHistory([])
      }}>Clear filters</Button>}
    </form>
    {query.isPending && <p role="status">Loading initiatives…</p>}
    {query.isError && <div role="alert" className="space-y-2">
      <p>Could not load initiatives for this workspace.</p>
      <Button variant="outline" onClick={()=>void query.refetch()}>Retry initiatives</Button>
    </div>}
    {query.isSuccess && (!query.data.items.length ? <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
      {search||state?'No matching initiatives.':'No initiatives on this page. Add one under Project updates.'}
    </p> : <ul className="divide-y rounded-xl border bg-card">
      {query.data.items.map(item=><li key={item.id}>
        <Link to={'/organizations/'+org+'?project='+item.projectId+'&updates=initiatives'}
          className="control-focus grid gap-3 rounded-md p-3 hover:bg-muted/60 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,auto)_9rem] sm:items-center">
          <div className="min-w-0">
            <p className="font-medium wrap-anywhere">{item.title}</p>
            <p className="text-xs text-muted-foreground wrap-anywhere">{item.project}</p>
          </div>
          <div className="grid gap-1 text-sm">
            <span>{item.state}</span>
            <span className="text-xs text-muted-foreground">{item.date?'Target '+item.date:'No target date'}</span>
          </div>
          {item.linked>0 ? <div className="grid gap-1 text-xs text-muted-foreground">
            <progress className="h-1.5 w-full accent-primary" aria-label={item.title+' progress'} max={item.linked} value={item.completed}/>
            <span>{item.completed} of {item.linked} issues done</span>
          </div> : <span className="text-xs text-muted-foreground">No linked issues</span>}
        </Link>
      </li>)}
    </ul>)}
    {(history.length>0||query.data?.next) && <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" disabled={!history.length} onClick={()=>setHistory(history.slice(0,-1))}>Previous initiatives</Button>
      <Button variant="outline" size="sm" disabled={!query.data?.next} onClick={()=>{
        const next=query.data?.next
        if(next)setHistory([...history,next])
      }}>Next initiatives</Button>
    </div>}
  </section>
}
