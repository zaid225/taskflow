import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { reference } from './issue-tools'
import { DiscussionInbox } from './discussion-inbox'
import { useState } from 'react'
import { LabelDot, ProjectDirectory, LabelDirectory } from './workspace-directory'
import { Link, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PriorityBadge, StatusBadge, TaskDueDate } from '@/features/tasks/components/task-badges'
import type { Directory } from '../../../shared/schemas/organizations'
import type { WorkspaceIssue } from '../../../shared/schemas/project-work'
import { useOrganizationApi } from './use-workspaces'

const sections = {
  'My issues':'Tickets assigned to you across this organization.',
  'All issues':'Tickets from all projects you can access.',
  'All projects':'Open a project to manage issues, sprints and epics.',
  Labels:'Select a label to see matching issues, including completed ones.',
  Inbox:'Latest comments from other people in your projects. Read status syncs across devices.',
  Triage:'Open tickets without an assignee. Select a ticket to set its priority and owner.',
  Roadmap:'Sprints and epics across projects, ordered by due date.',
}
export function WorkspaceOverview({directory,userId}:{directory:Directory;userId:string}) {
  const [params,setParams]=useSearchParams()
  const tab=(Object.keys(sections) as (keyof typeof sections)[]).find(key=>key===params.get('tab'))??'My issues'
  const label=tab==='All issues'?params.get('label'):null
  const directoryView=tab==='All projects'||tab==='Labels'
  function changeTab(next:string,filter?:string) {
    setParams({view:'work',tab:next,...(filter?{label:filter}:{})})
    setSearch('')

  }
  const [search,setSearch]=useState('')
  const showDone=params.has('done')?params.get('done')==='1':!!label
  function setShowDone(value:boolean) {
    const next=new URLSearchParams(params)
    next.set('done',value?'1':'0')
    setParams(next,{replace:true})
  }
  const api=useOrganizationApi()
  const {id}=directory
  const self=directory.ownerId===userId?'owner':directory.people.find(m=>m.userId===userId)?.id
  const rules=useQuery({queryKey:['rules',userId,id],queryFn:()=>api<WorkflowSettings>('/'+id+'/rules'),
    enabled:tab!=='Inbox',retry:false,gcTime:0})
  const query=useQuery({queryKey:['project-work',userId,id,'overview'],queryFn:()=>api<WorkspaceIssue[]>('/'+id+'/overview'),
    enabled:tab!=='Inbox', retry:false,gcTime:0,refetchInterval:30000})
  const rows=query.isSuccess ? query.data.filter(item=>{
    if((item.status==='done'||item.status==='cancelled') && (!showDone || tab==='Triage')) return false
    if(!(reference(item.id)+' '+item.id+' '+item.title+' '+item.project).toLowerCase().includes(search.trim().toLowerCase())) return false
    if(tab==='All issues') return item.kind==='ticket' && (!label || item.labels?.some(l=>l.toLowerCase()===label.toLowerCase()))
    if(tab==='Roadmap') return item.kind!=='ticket'
    return item.kind==='ticket' && (tab==='Triage'?item.assignee===null:item.assignee===self)
  }):[]
  return <section className="space-y-4">
    <nav className="workspace-tabs flex gap-1 overflow-x-auto pb-1" aria-label="Work across projects">
      {Object.keys(sections).map(key=><Button key={key} size="sm" variant={tab===key?'secondary':'ghost'} aria-pressed={tab===key}
        className="rounded-full" onClick={()=>changeTab(key)}>{key}</Button>)}
    </nav>
    <p className="text-sm text-muted-foreground">{sections[tab]}</p>
    {tab==='Inbox' ? <DiscussionInbox self={self} key={userId+id} org={id} userId={userId}/> : <>
    <div className="flex flex-wrap items-center gap-3">
      <Input className="min-w-44 flex-1" type="search" aria-label="Find work across projects" placeholder={directoryView?'Filter by name…':'Find an issue or project…'} value={search} onChange={e=>setSearch(e.target.value)}/>
      {tab==='Labels' && directory.ownerId===userId && <Button asChild size="sm"><Link to="?view=rules#labels">Manage labels</Link></Button>}
      {label && <Button variant="secondary" onClick={()=>changeTab(tab)}>Clear label · {label}</Button>}
      {!directoryView && tab!=='Triage' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showDone} onChange={e=>setShowDone(e.target.checked)}/>Show done and cancelled</label>}
    </div>
    {query.isPending && <p role="status">Loading project work…</p>}
    {query.isError && <Button variant="outline" onClick={()=>void query.refetch()}>Retry loading work</Button>}
    {query.isSuccess && tab==='All projects' && <ProjectDirectory org={id} search={search.trim()} items={query.data}/>}
    {query.isSuccess && tab==='Labels' && <LabelDirectory labels={rules.data?.labels} search={search.trim()} items={query.data} select={name=>changeTab('All issues',name)}/>}
    {!directoryView && <>
    {query.isSuccess && !rows.length && <div className="space-y-3 rounded-xl border border-dashed p-8 text-center text-sm">
      <p>{search || label?'No matches.':tab==='All issues'?'No issues to show.':tab==='Triage'?'All open tickets have an owner.':tab==='My issues'?'Nothing assigned to you here yet.':'No milestones to show. Create a sprint or epic in a project.'}</p>
      <Button variant="outline" asChild><Link to={'/organizations/'+id}>Browse projects</Link></Button>
    </div>}
    <ul className="divide-y rounded-xl bg-card">
      {rows.map(row=><li key={row.id}><Link to={'/organizations/'+id+'?project='+row.projectId+'&issue='+row.id}
        className="flex flex-wrap items-center gap-3 rounded-lg p-3 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        <div className="min-w-40 flex-1 wrap-anywhere"><span className="block text-xs text-muted-foreground">{reference(row.id)} · {row.project} · {row.kind}</span><strong>{row.title}</strong></div>
        {row.labels?.map(name=><span className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-1 text-xs wrap-anywhere" key={name}>
          <LabelDot name={name} labels={rules.data?.labels}/>{name}
        </span>)}
        {row.startDate && <span className="text-xs">Starts {row.startDate}</span>}
        <TaskDueDate date={row.dueDate}/><PriorityBadge priority={row.priority}/><StatusBadge status={row.status} label={{...rules.data?.names,backlog:"Backlog",in_review:"In Review",cancelled:"Cancelled"}[row.status]} color={{...rules.data?.colors,backlog:undefined,in_review:undefined,cancelled:undefined}[row.status]}/>
      </Link></li>)}
    </ul></>}</>}
  </section>
}
