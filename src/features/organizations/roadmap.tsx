import { monthSpan } from './roadmap-dates'
import { useState } from 'react'
import { Link } from 'react-router'
import { ChevronLeft,ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import { localDateKey,shiftMonth,dateFromKey } from '@/features/tasks/data/calendar-dates'
import type { WorkspaceIssue } from '../../../shared/schemas/project-work'

const formatter=new Intl.DateTimeFormat(undefined,{month:'short',year:'numeric',timeZone:'UTC'})

export function Roadmap({items,org}:{items:WorkspaceIssue[];org:string}){
  const today=localDateKey(new Date()).slice(0,7)
  const [month,setMonth]=useState(today)
  const [kind,setKind]=useState('')
  const [project,setProject]=useState('')
  const projects=new Map(items.map(i=>[i.projectId,i.project]))
  const visible=items.filter(i=>(!kind||kind===i.kind)&&(!projects.has(project)||project===i.projectId))
  const scheduled=visible.filter(i=>i.dueDate||i.startDate)
  const months=[month,shiftMonth(month,1),shiftMonth(month,2)]
  const rows=scheduled.filter(i=>months.some(m=>monthSpan(i,m)))
  function title(i:WorkspaceIssue){
    return <Link className="control-focus grid min-w-0 gap-1 p-3 text-sm hover:bg-muted" to={'/organizations/'+org+'?project='+i.projectId+'&issue='+i.id+'&full=1'}>
      <span className="font-medium wrap-anywhere">{i.title}</span>
      <span className="text-xs text-muted-foreground">{i.project} · {i.kind}</span>
      <span className="flex flex-wrap items-center gap-2 text-xs"><StatusBadge status={i.status}/>
        {i.startDate && 'Starts '+i.startDate} {i.dueDate && 'Due '+i.dueDate}</span>
    </Link>
  }
  return <section className="space-y-3" aria-label="Project roadmap">
    <div className="flex flex-wrap items-center gap-2">
      <TaskSelect className="w-auto max-w-full" aria-label="Roadmap project" value={projects.has(project)?project:''} onChange={e=>setProject(e.target.value)}>
        <option value="">All projects</option>
        {[...projects].map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </TaskSelect>
      <TaskSelect className="w-auto" aria-label="Roadmap type" value={kind} onChange={e=>setKind(e.target.value)}>
        <option value="">All work</option><option value="sprint">Sprints</option><option value="epic">Epics</option>
      </TaskSelect>
      <div className="ml-auto flex gap-1">
        <Button size="icon-sm" variant="outline" aria-label="Previous three months" onClick={()=>setMonth(shiftMonth(month,-3))}><ChevronLeft/></Button>
        <Button size="sm" variant="outline" onClick={()=>setMonth(today)}>Today</Button>
        <Button size="icon-sm" variant="outline" aria-label="Next three months" onClick={()=>setMonth(shiftMonth(month,3))}><ChevronRight/></Button>
      </div>
    </div>
    <div className="divide-y overflow-hidden rounded-xl border">
      <div aria-live="polite" className="grid grid-cols-3 bg-muted text-center text-xs font-medium md:grid-cols-[32%_1fr_1fr_1fr]">
        <span className="hidden py-3 md:block">Project work</span>
        {months.map(m=><span className="py-3" key={m}>{formatter.format(dateFromKey(m+'-01'))}</span>)}
      </div>
      {rows.map(i=><div key={i.id} className="grid grid-cols-3 md:grid-cols-[32%_1fr_1fr_1fr]">
        <div className="col-span-3 md:col-span-1">{title(i)}</div>
        {months.map(m=>{
          const span=monthSpan(i,m)
          return <div key={m} aria-hidden className="relative flex min-h-10 items-center border-l">
            {span && <span style={span} className={'absolute h-3 rounded-sm '+(i.kind==='epic'?'bg-primary':'bg-primary/50')}/>}
          </div>
        })}
      </div>)}
      {!rows.length&&<div className="p-4 text-sm">No scheduled work in this period. {scheduled.length>0&&
        <Button variant="link" onClick={()=>setMonth((scheduled[0].startDate??scheduled[0].dueDate!).slice(0,7))}>Jump to work</Button>}</div>}
    </div>
    {visible.some(i=>!i.startDate&&!i.dueDate)&&<details open><summary className="control-focus cursor-pointer text-sm font-medium">Unscheduled</summary>
      {visible.filter(i=>!i.startDate&&!i.dueDate).map(i=><div key={i.id}>{title(i)}</div>)}
    </details>}
  </section>
}
