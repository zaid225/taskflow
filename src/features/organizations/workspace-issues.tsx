import { TriageActions } from './triage-actions'
import { Bell, BellOff, ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { PriorityBadge, StatusBadge, TaskDueDate } from '@/features/tasks/components/task-badges'
import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import type { IntakeAction, WorkspaceIssue } from '../../../shared/schemas/project-work'
import { issueStatuses, type IssueStatus } from '../../../shared/schemas/issue-workflow'
import { taskPriorities } from '../../../shared/schemas/tasks'
import type { WorkspaceIssueDisplay } from './issue-views'
import { cn } from '@/lib/utils'
import { reference } from './issue-tools'
import { LabelDot } from './workspace-directory'
import { useOrganizationApi } from './use-workspaces'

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
  function status(value:IssueStatus) {
    return <StatusBadge status={value} label={names[value]} color={colors[value]}/>
  }
  function list(items:WorkspaceIssue[],grouped:WorkspaceIssueDisplay['grouping']='None'){
    return <ul className="divide-y divide-border/50">
      {items.map(row=><li key={row.id} className="flex items-center gap-1 rounded-md px-2 hover:bg-muted/60 focus-within:bg-muted/60">
        <Link to={'/organizations/'+org+'?project='+row.projectId+'&issue='+row.id}
          className={cn('control-focus flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 rounded text-sm',
            display.density==='compact'?'py-1.5':'py-3')}>
          <code className="text-xs text-muted-foreground">{reference(row.id,row.issueNumber,row.issueKey)}</code>
          {grouped!=='Status' && status(row.status)}
          <span className="w-full font-medium wrap-anywhere md:w-auto md:min-w-44 md:flex-1">{row.title}</span>
          {display.showLabels && row.labels?.map(name=><span className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs wrap-anywhere" key={name}>
            <LabelDot name={name} labels={rules?.labels}/>{name}
          </span>)}
          {grouped!=='Project' && <span className="max-w-48 truncate text-xs text-muted-foreground">{row.project} {row.kind!=='ticket'&&'· '+row.kind}</span>}
          {grouped!=='Priority' && <PriorityBadge priority={row.priority}/>}
          {row.startDate && <span className="text-xs">Starts {row.startDate}</span>}
          {activity && row.lastComment?<span className="text-xs">Commented {new Date(row.lastComment).toLocaleDateString()}</span>:<TaskDueDate date={row.dueDate}/>}
        </Link>
        {triage && row.revision && <TriageActions item={row} review={review=>route.mutate({row,review})} busy={route.isPending}
          take={()=>route.mutate({row,decline:false})}
          decline={row.following!=null?()=>route.mutate({row,decline:true}):undefined}/>}
        {row.following!=null && <Button size="icon-sm" variant="ghost" disabled={follow.isPending}
          title={row.following?'Unsubscribe':'Subscribe'} aria-label={(row.following?'Unsubscribe from ':'Subscribe to ')+row.title}
          onClick={()=>follow.mutate(row)}>{row.following?<Bell className="text-primary"/>:<BellOff className="text-muted-foreground"/>}</Button>}
      </li>)}
    </ul>
  }
  if(activity)return list([...rows].sort((a,b)=>Date.parse(b.lastComment!)-Date.parse(a.lastComment!)))
  if(display.grouping==='None')return list(rows)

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
  return <div className="space-y-2">{keys.map(key=>{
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
