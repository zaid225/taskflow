import { TriageActions } from './triage-actions'
import { Bell, BellOff, ChevronRight, Ellipsis, ExternalLink, Link2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PriorityBadge, StatusBadge, TaskDueDate } from '@/features/tasks/components/task-badges'
import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import type { BulkIssues, IntakeAction, WorkspaceIssue } from '../../../shared/schemas/project-work'
import { issueNames, issueStatuses, type IssueStatus } from '../../../shared/schemas/issue-workflow'
import { taskPriorities, type TaskPriority } from '../../../shared/schemas/tasks'
import type { WorkspaceIssueDisplay } from './issue-views'
import { cn } from '@/lib/utils'
import { focusAdjacentIssue, issueHref, reference } from './issue-tools'
import { LabelDot } from './workspace-directory'
import { useOrganizationApi } from './use-workspaces'
import { laneChange, laneOptions } from './issue-lanes'

type Props = {
  triage?:string
  rows:WorkspaceIssue[]
  org:string
  userId:string
  rules?:WorkflowSettings
  display:WorkspaceIssueDisplay
  activity:boolean
}

export function WorkspaceIssues({triage,rows,org,userId,rules,display,activity}:Props) {
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const navigate=useNavigate()
  const location=useLocation()
  const returnTo='/organizations/'+org+location.search
  const focusIssue=location.state?.focusIssue
  const focusAvailable=typeof focusIssue==='string'&&rows.some(row=>row.id===focusIssue)
  const listRoot=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(focusAvailable)Array.from(listRoot.current?.querySelectorAll<HTMLElement>('[data-issue-title]')??[])
      .find(link=>link.dataset.issueTitle===focusIssue)?.focus()
  },[focusIssue,focusAvailable])
  const [statusRow,setStatusRow] = useState<string>()
  const [actionRow,setActionRow] = useState<string>()
  const activeRow=statusRow?rows.find(row=>row.id===statusRow):undefined
  const activeTeam=activeRow?.team?activeRow.projectId:undefined
  const teamWorkflow=useQuery({
    queryKey:['rules',userId,org,activeTeam],enabled:!!activeTeam,retry:false,gcTime:0,
    queryFn:()=>api<WorkflowSettings>('/'+org+'/spaces/'+activeTeam+'/rules'),
  })
  const update=useMutation({
    mutationFn:({row,change}:{row:WorkspaceIssue;change:BulkIssues['change']})=>
      api('/'+org+'/projects/'+row.projectId+'/items','PATCH',{items:[{id:row.id,revision:row.revision}],change}),
    onSuccess:()=>toast.success('Issue updated'),
    onSettled:()=>cache.invalidateQueries({queryKey:['project-work',userId,org]}),
  })
  const route=useMutation({
    mutationFn:({row,decline,review}:{row:WorkspaceIssue;decline?:boolean;review?:IntakeAction})=>api('/'+org+'/projects/'+row.projectId+'/items','PATCH',{
      items:[{id:row.id,revision:row.revision}],change:review?{triage:review}:decline?{status:'cancelled'}:{assignee:triage},
    }),
    onError:()=>toast.error('Could not triage this issue. Check access or refresh and retry.'),
    onSuccess:(_,action)=>toast.success(action.review?{accept:'Accepted without assigning',snooze:'Snoozed for 24 hours',restore:'Returned to triage'}[action.review]:action.decline?'Issue cancelled':'Assigned to you'),
    onSettled:()=>cache.invalidateQueries({queryKey:['project-work',userId,org]}),
  })
  const follow=useMutation({
    mutationFn:(row:WorkspaceIssue)=>api('/'+org+'/projects/'+row.projectId+'/items/'+row.id+'/subscription','PUT',{following:!row.following}),
    onSuccess:(_,row)=>toast.success(row.following?'Unsubscribed':'Subscribed'),
    onError:()=>toast.error('Could not update subscription. Try again.'),
    onSettled:()=>cache.invalidateQueries({queryKey:['project-work',userId,org]}),
  })
  const names:Partial<Record<IssueStatus,string>>=rules?.names??{}
  const colors={...rules?.colors}
  function status(value:IssueStatus,label?:string) {
    return <StatusBadge status={value} label={label??names[value]} color={colors[value]}/>
  }
  function list(items:WorkspaceIssue[],grouped:WorkspaceIssueDisplay['grouping']='None'){
    return <ul className="divide-y divide-border/50">
      {items.map(row=>{
        const editable=row.kind==='ticket'&&row.revision!==undefined&&!activity&&!triage
        const busy=update.isPending
        const options=statusRow===row.id?laneOptions(row.advanced,row.team?teamWorkflow.data:rules):[]
        return <li key={row.id} className="flex flex-wrap items-center gap-1 rounded-md px-2 hover:bg-muted/60 focus-within:bg-muted/60">
        <Link to={issueHref(org,row.projectId,row.id)} state={{returnTo}}
          data-issue-title={row.id} aria-keyshortcuts="J K Shift+F10 Control+Enter Meta+Enter"
          onContextMenu={event=>{
            if(window.getSelection()?.toString())return
            event.preventDefault()
            setActionRow(row.id)
          }}
          onKeyDown={event=>{
            if(event.nativeEvent.isComposing || event.altKey)return
            if(event.shiftKey&&!event.ctrlKey&&!event.metaKey&&event.key==='F10'){
              event.preventDefault()
              setActionRow(row.id)
            }else if(!event.shiftKey&&(event.ctrlKey||event.metaKey)&&event.key==='Enter'){
              event.preventDefault()
              void navigate(issueHref(org,row.projectId,row.id,true),{state:{returnTo}})
            }else if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&focusAdjacentIssue(event.currentTarget,event.key.toLowerCase())){
              event.preventDefault()
            }
          }}
          className={cn('control-focus flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 rounded text-sm',
            display.density==='compact'?'py-1.5':'py-3')}>
          <code className="text-xs text-muted-foreground">{reference(row.id,row.issueNumber,row.issueKey)}</code>
          {!editable && grouped!=='Status' && status(row.status,row.laneName??undefined)}
          <span className="w-full font-medium wrap-anywhere md:w-auto md:min-w-44 md:flex-1">{row.title}</span>
          {display.showLabels && row.labels?.map(name=><span className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs wrap-anywhere" key={name}>
            <LabelDot name={name} labels={rules?.labels}/>{name}
          </span>)}
          {grouped!=='Project' && <span className="max-w-48 truncate text-xs text-muted-foreground">{row.project} {row.kind!=='ticket'&&'· '+row.kind}</span>}
          {!editable && grouped!=='Priority' && <PriorityBadge priority={row.priority}/>}
          {row.startDate && <span className="text-xs">Starts {row.startDate}</span>}
          {activity && row.lastComment?<span className="text-xs">Commented {new Date(row.lastComment).toLocaleDateString()}</span>:<TaskDueDate date={row.dueDate}/>}
        </Link>
        {editable && <div className="flex flex-wrap items-center gap-1">
          <DropdownMenu open={statusRow===row.id} onOpenChange={open=>setStatusRow(open?row.id:undefined)}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 px-1" disabled={busy} aria-label={'Status for '+row.title}
                aria-description={'Current status: '+(row.laneName??names[row.status]??issueNames[row.status])}>
                {status(row.status,row.laneName??undefined)}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {row.team && teamWorkflow.isPending ? <DropdownMenuItem disabled>Loading team statuses…</DropdownMenuItem>
                : row.team && teamWorkflow.isError ? <DropdownMenuItem onSelect={event=>{event.preventDefault();void teamWorkflow.refetch()}}>Retry team statuses</DropdownMenuItem>
                : <DropdownMenuRadioGroup value={row.lane??row.status} onValueChange={value=>{
                  const option=options.find(entry=>entry.id===value)
                  if(option && value!==(row.lane??row.status))update.mutate({row,change:laneChange(option)})
                }}>
                  {options.map(option=><DropdownMenuRadioItem key={option.id} value={option.id}>{option.name}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>}
            </DropdownMenuContent>
          </DropdownMenu>
          <label className="relative inline-flex min-h-8 items-center rounded-md focus-within:ring-2 focus-within:ring-ring">
            <PriorityBadge priority={row.priority}/>
            <select className="absolute inset-0 size-full cursor-pointer opacity-0" aria-label={'Priority for '+row.title}
              value={row.priority} disabled={busy} onChange={event=>update.mutate({row,change:{priority:event.target.value as TaskPriority}})}>
              {taskPriorities.map(priority=><option key={priority}>{priority}</option>)}
            </select>
          </label>
        </div>}
        {triage && row.revision && <TriageActions item={row} review={review=>route.mutate({row,review})} busy={route.isPending}
          take={()=>route.mutate({row,decline:false})}
          decline={row.following!=null?()=>route.mutate({row,decline:true}):undefined}/>}
        {row.following!=null && <Button size="icon-sm" variant="ghost" disabled={follow.isPending}
          title={row.following?'Unsubscribe':'Subscribe'} aria-label={(row.following?'Unsubscribe from ':'Subscribe to ')+row.title}
          onClick={()=>follow.mutate(row)}>{row.following?<Bell className="text-primary"/>:<BellOff className="text-muted-foreground"/>}</Button>}
        <DropdownMenu open={actionRow===row.id} onOpenChange={open=>setActionRow(open?row.id:undefined)}>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={'Actions for '+row.title}><Ellipsis aria-hidden="true"/></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild><Link to={issueHref(org,row.projectId,row.id,true)} state={{returnTo}}>
              <ExternalLink aria-hidden="true"/>Open full page
            </Link></DropdownMenuItem>
            <DropdownMenuItem onSelect={async()=>{
              try{
                await navigator.clipboard.writeText(new URL(issueHref(org,row.projectId,row.id,true),window.location.origin).href)
                toast.success('Issue link copied')
              }catch{toast.error('Could not copy issue link')}
            }}><Link2 aria-hidden="true"/>Copy link</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>})}
    </ul>
  }
  if(activity)return <div data-issues ref={listRoot}>{list([...rows].sort((a,b)=>Date.parse(b.lastComment!)-Date.parse(a.lastComment!)))}</div>
  const error=update.isError&&<p role="alert" className="mb-2 text-sm text-destructive">{update.error.message}</p>
  if(display.grouping==='None')return <div data-issues ref={listRoot}>{error}{list(rows)}</div>

  const groups = new Map<string, WorkspaceIssue[]>()
  const ordered = display.grouping==='Due date'
    ? [...rows].sort((a,b)=>(a.dueDate??'9999').localeCompare(b.dueDate??'9999'))
    : rows
  for (const row of ordered) {
    const key = display.grouping==='Status' ? row.status :
      display.grouping==='Priority' ? row.priority :
      display.grouping==='Project' ? row.projectId : row.dueDate?.slice(0,7) ?? 'No due date'
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key,[row])
  }
  const keys = display.grouping==='Status' ? issueStatuses :
    display.grouping==='Priority' ? [...taskPriorities].reverse() :
    display.grouping==='Project' ? [...groups.keys()].sort((a,b)=>groups.get(a)![0].project.localeCompare(groups.get(b)![0].project)) :
    [...groups.keys()].sort()
  return <div data-issues ref={listRoot} className="space-y-2">{error}{keys.map(key=>{
    const items=groups.get(key)
    if (!items?.length) return null
    const first=items[0]
    return <details key={key} open className="group">
      <summary className="control-focus flex cursor-pointer list-none items-center gap-2 rounded-md border-l-2 border-primary/45 bg-muted/70 px-2.5 py-2 text-xs font-medium">
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"/>
        {display.grouping==='Status'?status(first.status):
          display.grouping==='Priority'?<PriorityBadge priority={first.priority}/>:
          display.grouping==='Project'?<span className="wrap-anywhere">{first.project}</span>:key}
        <span className="text-muted-foreground tabular-nums" aria-label={items.length+' items'}>{items.length}</span>
      </summary>
      {list(items,display.grouping)}
    </details>
  })}</div>
}
