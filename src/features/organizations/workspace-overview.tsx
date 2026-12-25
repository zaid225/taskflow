import { WorkspaceInitiatives } from './workspace-initiatives'
import { WorkspaceViews } from './workspace-views'
import { Roadmap } from './roadmap'
import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { WorkspaceSearch } from './workspace-search'
import { needsTriage, reference, triageQueue, triageQueues } from './issue-tools'
import { DiscussionInbox } from './discussion-inbox'
import { useState } from 'react'
import { ProjectDirectory, LabelDirectory, ReviewDirectory } from './workspace-directory'
import { Link, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { WorkspaceIssues } from './workspace-issues'
import { workspaceIssueDisplay, type WorkspaceIssueDisplay } from './issue-views'
import { usePreference } from './use-inbox'
import { toast } from 'sonner'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { Plus, SlidersHorizontal } from 'lucide-react'
import type { Directory } from '../../../shared/schemas/organizations'
import type { WorkspaceIssue } from '../../../shared/schemas/project-work'
import { useOrganizationApi } from './use-workspaces'

const sections = {
  'My issues':'Your assignments, subscriptions and activity across projects.',
  'All issues':'Tickets from all projects you can access.',
  'All projects':'Open a project to manage issues, sprints and epics.',
  Labels:'Select a label to see matching issues, including completed ones.',
  Inbox:'Updates from projects you can access. Read status syncs across devices.',
  Reviews:'Choose a project to connect GitHub or open its pull requests and reviews.',
  Triage:'Review unassigned tickets. Taking an issue assigns it to you.',
  Views:'Find saved views shared by project owners.',
  Search:'Search projects, documents, issues, labels, comments, sprints and epics.',
  Roadmap:'Sprints and epics across projects, ordered by due date.',
}
const defaultDisplay:WorkspaceIssueDisplay={grouping:'Status',density:'compact',showLabels:true}
export function WorkspaceOverview({directory,userId}:{directory:Directory;userId:string}) {
  const [params,setParams]=useSearchParams()
  const tab=(Object.keys(sections) as (keyof typeof sections)[]).find(key=>key===params.get('tab'))??'My issues'
  const [timeline,setTimeline]=useState(false)
  const initiatives=tab==='Roadmap'&&params.get('roadmap')==='initiatives'
  const [display,saveDisplay]=usePreference(
    'taskflow:issue-display:v1:'+JSON.stringify([userId,directory.id,tab]), workspaceIssueDisplay, defaultDisplay,
  )
  function updateDisplay(next:WorkspaceIssueDisplay) {
    try { saveDisplay(next) } catch { toast.error('Could not save display preferences on this device.') }
  }
  const label=tab==='All issues'?params.get('label'):null
  const reviews=tab==='Reviews'
  const directoryView=tab==='All projects'||tab==='Labels'||tab==='Search'||tab==='Views'||reviews
  function changeTab(next:string,filter?:string) {
    setParams({view:'work',tab:next,...(filter?{label:filter}:{})})
  }
  const search=params.get('q')?.slice(0,160)??''
  function setSearch(value:string) {
    const next=new URLSearchParams(params)
    if(value)next.set('q',value.slice(0,160))
    else next.delete('q')
    setParams(next,{replace:true})
  }
  const api=useOrganizationApi()
  const {id}=directory
  const self=directory.ownerId===userId?'owner':directory.people.find(m=>m.userId===userId)?.id
  const needsOverview=!initiatives&&tab!=='Inbox'&&tab!=='Search'&&tab!=='Views'&&!reviews
  const rules=useQuery({queryKey:['rules',userId,id],queryFn:()=>api<WorkflowSettings>('/'+id+'/rules'),
    enabled:needsOverview,retry:false,gcTime:0})
  const query=useQuery({queryKey:['project-work',userId,id,'overview'],queryFn:()=>api<WorkspaceIssue[]>('/'+id+'/overview'),
    enabled:needsOverview, retry:false,gcTime:0,refetchInterval:30000})
  const choices=tab==='Triage' && query.data?.some(row=>row.triageAccepted!==undefined)?triageQueues:tab==='My issues'?['Assigned',...(query.data?.some(i=>i.issueNumber)?['Created']:[]),'Subscribed','Activity']:tab==='All issues'?['All','Active','Backlog']:[]
  const mode=choices.find(choice=>choice===params.get('mode'))??choices[0]
  const showDone=params.has('done')?params.get('done')==='1':!!label || mode==='Created' || mode==='Activity' || mode==='Subscribed'
  function setShowDone(value:boolean) {
    const next=new URLSearchParams(params)
    next.set('done',value?'1':'0')
    setParams(next,{replace:true})
  }
  const rows=query.isSuccess ? query.data.filter(item=>{
    if(mode==='Created'&&!item.createdByMe)return false
    if(mode==='Subscribed'&&!item.following)return false
    if(mode==='Activity'&&!item.lastComment)return false
    if(mode==='Active'&&['done','cancelled','backlog'].includes(item.status))return false
    if(mode==='Backlog'&&item.status!=='backlog')return false
    if((item.status==='done'||item.status==='cancelled') && (!showDone || tab==='Triage')) return false
    if(!(reference(item.id,item.issueNumber,item.issueKey)+' '+reference(item.id,item.issueNumber)+' '+reference(item.id)+' '+item.id+' '+item.title+' '+item.project+' '+(item.labels??[]).join(' ')).toLowerCase().includes(search.trim().toLowerCase())) return false
    if(tab==='All issues') return item.kind==='ticket' && (!label || item.labels?.some(l=>l.toLowerCase()===label.toLowerCase()))
    if(tab==='Roadmap') return item.kind!=='ticket'
    return item.kind==='ticket' && (tab==='Triage'?needsTriage(item)&&(!mode||triageQueue(item)===mode):mode!=='Assigned'||item.assignee===self)
  }):[]
  return <section className="space-y-4">
    <nav className="workspace-tabs flex gap-1 overflow-x-auto pb-1" aria-label="Work across projects">
      {Object.keys(sections).map(key=><Button key={key} size="sm" variant={tab===key?'secondary':'ghost'} aria-pressed={tab===key}
        className="rounded-full" onClick={()=>changeTab(key)}>{key}</Button>)}
    </nav>
    {(!!choices.length || tab==='All projects') && <div className="flex flex-wrap items-center gap-2">
      {choices.map(choice=><Button key={choice} variant={mode===choice?'secondary':'outline'} className="rounded-full" size="sm"
        aria-pressed={choice===mode} onClick={()=>{
          const next=new URLSearchParams(params)
          next.set('mode',choice)
          next.delete('done')
          setParams(next)
        }}>{choice}</Button>)}
      {!!choices.length && <Button asChild size="sm" className="ml-auto"><Link to="?new=issue"><Plus/>New issue</Link></Button>}
      {tab==='All projects' && directory.ownerId===userId && <Button asChild size="sm" className="ml-auto"><Link to="?new=project"><Plus/>New project</Link></Button>}
    </div>}
    <p className="text-xs text-muted-foreground">{mode==='Created'?'Tickets you created since issue numbering was enabled.':mode==='Activity'?'Issues you commented on, most recent comment first.':
      mode==='Subscribed'?'Issues you follow. Use the bell beside an issue to manage your subscription.':
      mode==='Backlog'?'Tickets waiting in the backlog.':mode==='Active'?'Open tickets outside the backlog.':sections[tab]}</p>
    {tab==='Roadmap' && <nav aria-label="Roadmap views" className="flex flex-wrap gap-2">
      <Button asChild variant={initiatives?'ghost':'secondary'} size="sm">
        <Link to="?view=work&tab=Roadmap" aria-current={!initiatives?'page':undefined}>Sprints and epics</Link>
      </Button>
      <Button asChild variant={initiatives?'secondary':'ghost'} size="sm">
        <Link to="?view=work&tab=Roadmap&roadmap=initiatives" aria-current={initiatives?'page':undefined}>Initiatives</Link>
      </Button>
    </nav>}
    {initiatives ? <WorkspaceInitiatives org={id} userId={userId}/> : tab==='Inbox' ? <DiscussionInbox self={self} key={userId+id} org={id} userId={userId}/> : <>
    <div className="flex flex-wrap items-center gap-3">
      <Input className="min-w-44 flex-1" type="search" aria-label={reviews?'Find a project for reviews':'Find work across projects'} maxLength={tab==='Views'||reviews?120:160} placeholder={directoryView?'Filter by name…':'Find an issue or project…'} value={search} onChange={e=>setSearch(e.target.value)}/>
      {tab==='Labels' && directory.ownerId===userId && <Button asChild size="sm"><Link to="?view=rules#labels">Manage labels</Link></Button>}
      {label && <Button variant="secondary" onClick={()=>changeTab(tab)}>Clear label · {label}</Button>}
      {tab==='Roadmap' && <Button variant="outline" aria-pressed={timeline} onClick={()=>setTimeline(!timeline)}>{timeline?'Show list':'Show timeline'}</Button>}
      {!directoryView && tab!=='Roadmap' && <details className="relative w-full rounded-md border sm:w-auto">
        <summary className="control-focus flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <SlidersHorizontal aria-hidden="true" className="size-4"/>Display
        </summary>
        <div className="space-y-3 border-t bg-popover p-3 sm:absolute sm:right-0 sm:z-10 sm:mt-1 sm:w-60 sm:rounded-lg sm:border sm:shadow-md">
          {mode!=='Activity' && <label className="grid gap-1 text-sm">Group by
            <TaskSelect value={display.grouping} onChange={e=>{
              const grouping=workspaceIssueDisplay.shape.grouping.parse(e.target.value)
              updateDisplay({...display,grouping})
            }}><option>Status</option><option>Priority</option><option>Project</option><option>Due date</option><option>None</option></TaskSelect>
          </label>}
          <label className="grid gap-1 text-sm">Row density
            <TaskSelect value={display.density} onChange={e=>{
              const density=workspaceIssueDisplay.shape.density.parse(e.target.value)
              updateDisplay({...display,density})
            }}><option value="compact">Compact</option><option value="comfortable">Comfortable</option></TaskSelect>
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={display.showLabels}
            onChange={e=>updateDisplay({...display,showLabels:e.target.checked})}/>Show issue labels</label>
          <Button size="sm" variant="ghost" onClick={()=>updateDisplay(defaultDisplay)}>Reset display</Button>
        </div>
      </details>}
      {!directoryView && tab!=='Triage' && mode!=='Active' && mode!=='Backlog' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showDone} onChange={e=>setShowDone(e.target.checked)}/>Show done and cancelled</label>}
    </div>
    {tab==='Search' && <WorkspaceSearch org={id} userId={userId} search={search}/>}
    {tab==='Views' && <WorkspaceViews user={userId} org={id} filter={search}/>}
    {reviews && <ReviewDirectory org={id} search={search}/>}
    {needsOverview && query.isPending && <p role="status">Loading project work…</p>}
    {needsOverview && query.isError && <Button variant="outline" onClick={()=>void query.refetch()}>Retry loading work</Button>}
    {query.isSuccess && tab==='All projects' && <ProjectDirectory org={id} search={search.trim()} items={query.data}/>}
    {query.isSuccess && tab==='Labels' && <LabelDirectory labels={rules.data?.labels} search={search.trim()} items={query.data} select={name=>changeTab('All issues',name)}/>}
    {!directoryView && <>
    {query.isSuccess && !rows.length && <div className="space-y-3 rounded-xl border border-dashed p-8 text-center text-sm">
      <p>{search || label?'No matching work items.':mode==='Created'?'No recorded creations.':mode==='Subscribed'?'No subscriptions to show.':mode==='Activity'?'No commented issues to show.':tab==='All issues'?'No issues to show.':tab==='Triage'?'No issues in this queue.':tab==='My issues'?'Nothing assigned to you here yet.':'No milestones to show. Create a sprint or epic in a project.'}</p>
      <Button variant="outline" asChild><Link to={'/organizations/'+id}>Browse projects</Link></Button>
    </div>}
    {tab==='Roadmap' && timeline ? <Roadmap items={rows} org={id} userId={userId}/> : <WorkspaceIssues triage={tab==='Triage'?self:undefined} rows={rows} org={id} userId={userId} rules={rules.data} display={tab==='Roadmap'?{...defaultDisplay,grouping:'Due date'}:display} activity={mode==='Activity'}/>}
    </>}</>}
  </section>
}
