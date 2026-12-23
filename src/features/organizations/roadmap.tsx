import { monthSpan } from './roadmap-dates'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { CalendarDays,ChevronLeft,ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useOrganizationApi, WorkspaceApiError } from './use-workspaces'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import { localDateKey,shiftMonth,dateFromKey } from '@/features/tasks/data/calendar-dates'
import { planningDateChange, type PlanningDateChange, type WorkspaceIssue } from '../../../shared/schemas/project-work'

const formatter=new Intl.DateTimeFormat(undefined,{month:'short',year:'numeric',timeZone:'UTC'})

export function Roadmap({items,org,userId}:{items:WorkspaceIssue[];org:string;userId:string}){
  const today=localDateKey(new Date()).slice(0,7)
  const [month,setMonth]=useState(today)
  const [kind,setKind]=useState('')
  const [project,setProject]=useState('')
  const [editing,setEditing]=useState<string>()
  const trigger=useRef<HTMLButtonElement>(null)
  const todayButton=useRef<HTMLButtonElement>(null)
  const selected=items.find(item=>item.id===editing && item.revision && item.kind!=='ticket')
  const projects=new Map(items.map(i=>[i.projectId,i.project]))
  const visible=items.filter(i=>(!kind||kind===i.kind)&&(!projects.has(project)||project===i.projectId))
  const scheduled=visible.filter(i=>i.dueDate||i.startDate)
  const months=[month,shiftMonth(month,1),shiftMonth(month,2)]
  const rows=scheduled.filter(i=>months.some(m=>monthSpan(i,m)))
  function title(i:WorkspaceIssue){
    return <div className="flex min-w-0 items-start gap-1 pr-2">
      <Link className="control-focus grid min-w-0 flex-1 gap-1 p-3 text-sm hover:bg-muted"
        to={'/organizations/'+org+'?project='+i.projectId+'&issue='+i.id+'&full=1'}>
        <span className="font-medium wrap-anywhere">{i.title}</span>
        <span className="text-xs text-muted-foreground">{i.project} · {i.kind}</span>
        <span className="flex flex-wrap items-center gap-2 text-xs"><StatusBadge status={i.status}/>
          {i.startDate && 'Starts '+i.startDate} {i.dueDate && 'Due '+i.dueDate}</span>
      </Link>
      {!!i.revision && i.kind!=='ticket' && <Button size="icon-sm" variant="ghost" className="mt-2 text-muted-foreground"
        aria-label={'Edit dates for '+i.title} title="Edit dates" onClick={event=>{
          trigger.current=event.currentTarget
          setEditing(i.id)
        }}><CalendarDays aria-hidden="true"/></Button>}
    </div>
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
        <Button ref={todayButton} size="sm" variant="outline" onClick={()=>setMonth(today)}>Today</Button>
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
    {selected && <RoadmapDateEditor key={selected.id} item={selected} org={org} userId={userId}
      close={()=>setEditing(undefined)} restoreFocus={()=>{
        const button=trigger.current?.isConnected?trigger.current:todayButton.current
        button?.focus()
      }}
      saved={input=>{
        const date=input.startDate??input.dueDate
        if(date && !months.some(m=>monthSpan(input,m)))setMonth(date.slice(0,7))
        setEditing(undefined)
      }}/>}
  </section>
}


function RoadmapDateEditor({item,org,userId,close,restoreFocus,saved}:{
  item:WorkspaceIssue
  org:string
  userId:string
  close:()=>void
  restoreFocus:()=>void
  saved:(input:PlanningDateChange)=>void
}) {
  const api=useOrganizationApi()
  const cache=useQueryClient()
  function currentDates(){
    return {startDate:item.startDate??null,dueDate:item.dueDate??null,revision:item.revision}
  }
  const [dates,setDates]=useState(currentDates)
  const parsed=planningDateChange.safeParse(dates)
  const stale=dates.revision!==item.revision
  const changed=dates.startDate!==(item.startDate??null)||dates.dueDate!==(item.dueDate??null)
  const scope=['project-work',userId,org]
  const mutation=useMutation({
    networkMode:'always',
    mutationFn:(input:PlanningDateChange)=>api('/'+org+'/projects/'+item.projectId+'/items/'+item.id+'/dates','PATCH',input),
    onSuccess:async(_,input)=>{
      await cache.invalidateQueries({queryKey:scope})
      toast.success('Roadmap dates saved')
      saved(input)
    },
    onError:async error=>{
      if(error instanceof WorkspaceApiError && ['STALE_ITEM','NOT_FOUND'].includes(error.code??''))
        await cache.invalidateQueries({queryKey:scope})
    },
  })
  return <Sheet open onOpenChange={open=>{if(!open && !mutation.isPending)close()}}>
    <SheetContent onCloseAutoFocus={event=>{event.preventDefault();restoreFocus()}}
      className="overflow-y-auto p-5 data-[side=right]:w-full sm:p-6">
      <SheetHeader className="pr-8 pl-0">
        <SheetTitle>Edit roadmap dates</SheetTitle>
        <SheetDescription className="wrap-anywhere">{item.title} · {item.project}</SheetDescription>
      </SheetHeader>
      <form className="grid gap-4" onSubmit={event=>{
        event.preventDefault()
        if(parsed.success && changed && !stale && !mutation.isPending)mutation.mutate(parsed.data)
      }}>
        <fieldset className="grid min-w-0 gap-3" disabled={mutation.isPending}>
          <label className="grid gap-1.5">Start date<Input type="date" value={dates.startDate??''}
            onChange={event=>setDates({...dates,startDate:event.target.value||null})}/></label>
          <label className="grid gap-1.5">Due date<Input type="date" value={dates.dueDate??''}
            onChange={event=>setDates({...dates,dueDate:event.target.value||null})}/></label>
        </fieldset>
        <p className="text-muted-foreground">Clear both dates to move the item to Unscheduled.</p>
        {!parsed.success && <p role="alert">{parsed.error.issues[0].message}</p>}
        {mutation.isError && <p role="alert">{mutation.error.message}</p>}
        {stale && <div className="space-y-2">
          <p role="status">The server dates changed while this form was open.</p>
          <Button type="button" variant="outline" disabled={mutation.isPending} onClick={()=>{
            setDates(currentDates())
            mutation.reset()
          }}>Load current dates</Button>
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!parsed.success||!changed||stale||mutation.isPending}>{mutation.isPending?'Saving…':'Save dates'}</Button>
          <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={close}>Cancel</Button>
        </div>
      </form>
    </SheetContent>
  </Sheet>
}
