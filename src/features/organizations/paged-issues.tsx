import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { issueNames, issueStatuses } from '../../../shared/schemas/issue-workflow'
import { taskPriorities } from '../../../shared/schemas/tasks'
import { Button } from '@/components/ui/button'
import type { OrgProject } from '../../../shared/schemas/project-work'
import type { useOrganizationApi } from './use-workspaces'

type Page = {items:{id:string;title:string;issueKey?:string|null;status:string;priority:string}[];next:string|null}

export function PagedIssues({org,user,project,api,open}:{org:string;user:string;project:OrgProject;api:ReturnType<typeof useOrganizationApi>;open:(id?:string)=>void}){
  const [history,setHistory]=useState<string[]>([])
  const [search,setSearch]=useState('')
  const [filters,setFilters]=useState({search:'',status:'',priority:''})
  const after=history.at(-1)
  const params=new URLSearchParams()
  for(const [key,value] of Object.entries({...filters,after})) if(value)params.set(key,value)
  const endpoint='/'+org+'/projects/'+project.id+'/issues'
  function applyFilters(next:typeof filters){
    setHistory([])
    setFilters(next)
  }
  const query=useQuery({queryKey:['project-work',user,org,project.id,'issue-page',filters,after??null],
    queryFn:()=>api<Page>(endpoint+(params.size?'?'+params:'')),gcTime:0,retry:false,refetchInterval:30000})
  return <section className="space-y-3">
    <Button variant="ghost" onClick={()=>open()}>Back to project</Button>
    <h2 className="text-lg font-semibold">{project.name} issues</h2>
    <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();applyFilters({...filters,search:search.trim()})}}>
      <label className="grid flex-1 gap-1 text-sm">Issue title or team key
        <Input type="search" maxLength={120} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search issues"/>
      </label>
      <label className="grid gap-1 text-sm">Status
        <TaskSelect value={filters.status} onChange={e=>applyFilters({...filters,status:e.target.value})}>
          <option value="">All statuses</option>
          {issueStatuses.map(status=><option key={status} value={status}>{issueNames[status]}</option>)}
        </TaskSelect>
      </label>
      <label className="grid gap-1 text-sm">Priority
        <TaskSelect value={filters.priority} onChange={e=>applyFilters({...filters,priority:e.target.value})}>
          <option value="">All priorities</option>
          {taskPriorities.map(priority=><option key={priority} value={priority}>{priority}</option>)}
        </TaskSelect>
      </label>
      <Button type="submit">Search</Button>
      <Button type="button" variant="ghost" onClick={()=>{setSearch('');applyFilters({search:'',status:'',priority:''})}}>Clear filters</Button>
    </form>
    {query.isPending&&<p role="status">Loading issues…</p>}
    {query.isError&&<Button onClick={()=>void query.refetch()}>Retry loading issues</Button>}
    {query.isSuccess&&<>{!query.data.items.length&&<p>No matching issues on this page.</p>}
      <ul className="divide-y">{query.data.items.map(i=><li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <button className="control-focus text-left font-medium" onClick={()=>open(i.id)}>{i.issueKey && <span className="mr-2 text-muted-foreground">{i.issueKey}</span>}{i.title}</button>
        <span className="text-sm text-muted-foreground">{i.status.replaceAll('_',' ')} · {i.priority}</span>
      </li>)}</ul></>}
    <nav aria-label="Issue pages" className="flex items-center gap-3">
      <Button variant="outline" disabled={!history.length} onClick={()=>setHistory(h=>h.slice(0,-1))}>Previous</Button>
      <span>Page {history.length+1}</span>
      <Button variant="outline" disabled={!query.data?.next} onClick={()=>{const next=query.data?.next;if(next)setHistory(h=>[...h,next])}}>Next</Button>
    </nav>
  </section>
}
