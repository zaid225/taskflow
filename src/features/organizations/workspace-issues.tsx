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
import { reference } from './issue-tools'
import { LabelDot } from './workspace-directory'
import { useOrganizationApi } from './use-workspaces'

type Props = {
  triage?:string
  rows:WorkspaceIssue[]
  org:string
  userId:string
  rules?:WorkflowSettings
  grouping:string
  activity:boolean
}

export function WorkspaceIssues({triage,rows,org,userId,rules,grouping,activity}:Props) {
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
  function list(items:WorkspaceIssue[],grouped=false){
    return <ul className="divide-y divide-border/50">
      {items.map(row=><li key={row.id} className="flex items-center gap-1 rounded-md px-2 hover:bg-muted/60 focus-within:bg-muted/60">
        <Link to={'/organizations/'+org+'?project='+row.projectId+'&issue='+row.id}
          className="control-focus flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 rounded py-2.5 text-sm">
          <code className="text-xs text-muted-foreground">{reference(row.id,row.issueNumber,row.issueKey)}</code>
          {!grouped && status(row.status)}
          <span className="w-full font-medium wrap-anywhere md:w-auto md:min-w-44 md:flex-1">{row.title}</span>
          {row.labels?.map(name=><span className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs wrap-anywhere" key={name}>
            <LabelDot name={name} labels={rules?.labels}/>{name}
          </span>)}
          <span className="max-w-48 truncate text-xs text-muted-foreground">{row.project} {row.kind!=='ticket'&&'· '+row.kind}</span>
          <PriorityBadge priority={row.priority}/>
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
  if(grouping==='Due date'){
    const months=new Map<string,WorkspaceIssue[]>()
    for(const row of [...rows].sort((a,b)=>(a.dueDate??'9999-99').localeCompare(b.dueDate??'9999-99'))){
      const key=row.dueDate?.slice(0,7)??'No due date'
      if(!months.has(key))months.set(key,[])
      months.get(key)!.push(row)
    }
    return <div className="grid gap-3">{[...months].map(([month,entries])=>
      <details key={month} open>
        <summary className="control-focus cursor-pointer rounded-lg bg-muted px-3 py-2 text-sm font-medium">{month} · {entries.length}</summary>
        {list(entries)}
      </details>)}</div>
  }
  if(grouping==='Priority')return list([...rows].sort((a,b)=>taskPriorities.indexOf(b.priority)-taskPriorities.indexOf(a.priority)))
  if(grouping!=='Status')return list(rows)
  return <div className="space-y-2">{issueStatuses.map(key=>{
    const items=rows.filter(row=>row.status===key)
    return items.length>0 && <details key={key} open className="group">
      <summary className="control-focus flex cursor-pointer list-none items-center gap-2 rounded-lg bg-muted px-2 py-2 text-xs">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none"/>
        {status(key)}<span className="text-muted-foreground">{items.length}</span>
      </summary>
      {list(items,true)}
    </details>
  })}</div>
}
