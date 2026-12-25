import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { laneChange,type LaneOption } from './issue-lanes'
import { taskPriorities } from '../../../shared/schemas/tasks'
import { bulkIssues, type BulkIssues, type WorkItem } from '../../../shared/schemas/project-work'

export type Selection = {
  checked: Map<string,number>
  toggle: (item:WorkItem)=>void
}

type Props = {
  busy:boolean
  rows:WorkItem[]
  checked:Selection['checked']
  select:(next:Selection['checked'])=>void
  statuses:readonly LaneOption[]
  roster:Map<string,string>
  apply:(input:BulkIssues,done:()=>void)=>void
}

export function IssueSelection({busy,rows,checked,select,statuses,roster,apply}:Props){
  const [field,setField]=useState('status')
  const [value,setValue]=useState('')
  const tickets=rows.filter(row=>row.kind==='ticket')
  const stale=tickets.filter(row=>checked.get(row.id)===row.revision).length!==checked.size
  const options=field==='status'?statuses.map(s=>[s.id,s.name])
    :field==='priority'?taskPriorities.map(p=>[p,p]):[['none','Unassigned'],...roster]
  const lane=field==='status'?statuses.find(s=>s.id===value):undefined
  const change=bulkIssues.safeParse({
    items:Array.from(checked,([id,revision])=>({id,revision})),
    change:lane?laneChange(lane):{[field]:value==='none'?null:value},
  })
  if(!tickets.length&&!checked.size)return null
  return <div className={'flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 text-xs '+(checked.size?'border border-primary/25 bg-primary/5':'text-muted-foreground')}>
    <Button size="sm" variant="ghost" disabled={busy||tickets.length>50||!tickets.length}
      onClick={()=>select(new Map(tickets.map(t=>[t.id,t.revision])))}>Select all ({tickets.length})</Button>
    {tickets.length>50 && <span>Filter to 50 tickets or select individually.</span>}
    {!checked.size?<span className="ml-auto hidden md:inline">On a title · J/K move · X select · Enter open</span>:<>
      <span role="status" className="font-medium">{checked.size} selected</span>
      <TaskSelect aria-label="Property to change" className="w-auto" value={field} disabled={busy} onChange={e=>{setField(e.target.value);setValue('')}}>
        <option value="status">Status</option><option value="priority">Priority</option><option value="assignee">Assignee</option>
      </TaskSelect>
      <TaskSelect aria-label="New property value" className="w-auto max-w-full" value={value} disabled={busy} onChange={e=>setValue(e.target.value)}>
        <option value="">Choose {field}…</option>
        {options.map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </TaskSelect>
      <Button size="sm" disabled={busy||stale||!change.success||!options.some(([id])=>id===value)}
        onClick={()=>{if(change.success)apply(change.data,()=>{select(new Map());setValue('')})}}>
        <Check/>Apply to {checked.size}
      </Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={()=>select(new Map())}><X/>Clear selection</Button>
      {stale&&<p role="alert">Selection changed. Clear and reselect after reviewing the latest tickets.</p>}
    </>}
  </div>
}
