import { useState } from 'react'
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { scheduleInput,shiftDay,type Schedule,type ScheduleInput } from '../../../shared/schemas/schedules'
import { useOrganizationApi } from './use-workspaces'

export function ProjectSchedules({path,scope}:{path:string;scope:string[]}){
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const endpoint=path+'/schedules'
  const queryKey=[...scope,endpoint]
  const query=useQuery({queryKey,queryFn:()=>api<Schedule[]>(endpoint),gcTime:0,refetchInterval:60000})
  const today=new Date().toISOString().slice(0,10)
  const [input,set]=useState<ScheduleInput>(()=>({id:crypto.randomUUID(),title:'',kind:'ticket',interval:7,next:today}))
  const save=useMutation({
    mutationFn:(value:ScheduleInput|string)=>typeof value==='string'?api(endpoint+'/'+value,'DELETE'):api(endpoint,'POST',value),
    onSuccess:async(_,value)=>{
      if(typeof value!=='string')set({...value,id:crypto.randomUUID(),title:''})
      toast.success(typeof value==='string'?'Schedule stopped':'Schedule created')
      await cache.invalidateQueries({queryKey})
    },
  })
  if(query.isPending)return <p role="status">Loading schedules…</p>
  if(query.isError)return <Button onClick={()=>void query.refetch()}>Retry schedules</Button>
  const parsed=scheduleInput.safeParse(input)
  return <section className="grid gap-4 rounded-xl border bg-card p-4 text-sm">
    <h2 className="font-semibold">Recurring work</h2>
    <p className="text-muted-foreground">Runs from midnight UTC. Each cycle closes its previous open sprint and carries unfinished tickets forward. Manual sprints stay separate. After a pause, only the latest missed run is created.</p>
    <form onSubmit={e=>{e.preventDefault();if(parsed.success&&!save.isPending)save.mutate(parsed.data)}}>
      <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
        <label>Schedule<TaskSelect value={input.kind} onChange={e=>set({...input,kind:e.target.value==='sprint'?'sprint':'ticket',interval:7})}>
          <option value="ticket">Recurring issue</option>
          <option value="sprint" disabled={query.data.some(row=>row.kind==='sprint')}>Automatic cycles</option>
        </TaskSelect></label>
        <label>Title<Input required minLength={3} maxLength={140} value={input.title} placeholder="Weekly support review" onChange={e=>set({...input,title:e.target.value})}/></label>
        <label>First run (UTC)<Input required type="date" min={today} max={shiftDay(today,366)} value={input.next} onChange={e=>set({...input,next:e.target.value})}/></label>
        <label>Repeat every<TaskSelect value={input.interval} onChange={e=>set({...input,interval:Number(e.target.value) as ScheduleInput['interval']})}>
          {input.kind==='ticket'&&<option value="1">Day</option>}
          <option value="7">Week</option><option value="14">2 weeks</option><option value="28">4 weeks</option>
        </TaskSelect></label>
        <Button disabled={!parsed.success||query.data.length>=12}>Create schedule</Button>
      </fieldset>
    </form>
    {save.isPending&&<p role="status">Updating schedules…</p>}
    {save.isError&&<p role="alert">{save.error.message}</p>}
    <p className="text-muted-foreground">{query.data.length} of 12 schedules · Completed projects pause until reopened.</p>
    {query.data.map(row=><div key={row.id} className="border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 wrap-anywhere"><strong>{row.title}</strong>
          <p>{row.kind==='sprint'?'Cycle':'Issue'} · Every {row.interval} {row.interval===1?'day':'days'} · Next {row.next} UTC</p>
        </div>
        <Button variant="outline" disabled={save.isPending} onClick={()=>{
          if(window.confirm('Stop '+row.title+' and remove its schedule history? Created items will remain.'))save.mutate(row.id)
        }}>Stop schedule</Button>
      </div>
      {!!row.history.length&&<details><summary className="cursor-pointer">Recent runs</summary>
        {row.history.map(run=><p key={run.item}>{run.date} · Created {row.kind}{row.kind==='sprint'&&' · Previous cycle completed '+run.completed+' · Moved '+run.moved}</p>)}
      </details>}
    </div>)}
  </section>
}
