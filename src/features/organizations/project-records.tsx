import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect, TaskTextarea } from '@/features/tasks/components/task-fields'
import { recordInput, recordStates, type ProjectActivity, type ProjectRecord } from '../../../shared/schemas/project-record'
import type { WorkItem } from '../../../shared/schemas/project-work'
import { reference } from './issue-tools'
import { useOrganizationApi } from './use-workspaces'

type Props={initialKind?:'Initiative'|'Release';owner:boolean;roster:Map<string,string>;path:string;scope:string[];items:WorkItem[];open:(item:WorkItem)=>void}
const categories=['Initiative','Release','Request','Milestone','Health'] as const
export function ProjectRecords({initialKind='Release',owner,roster,path,scope,items,open}:Props){
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const endpoint=path+'/records'
  const queryKey=[...scope,endpoint]
  const query=useQuery({queryKey,queryFn:()=>api<ProjectRecord[]>(endpoint),gcTime:0,retry:false})
  const [activity,toggle]=useState(false)
  const feed=useQuery({queryKey:[...scope,path,'activity'],queryFn:()=>api<ProjectActivity>(path+'/activity'),enabled:activity,retry:false,gcTime:0,refetchInterval:30000})
  const [kind,change]=useState<ProjectRecord['kind']>(initialKind)
  const [draft,edit]=useState<ProjectRecord>()
  const save=useMutation({
    mutationFn:(input:ProjectRecord)=>api<void>(endpoint,'PUT',input),
    onSuccess:async(_,record)=>{
      edit(undefined)
      toast.success(record.kind==='Leadership'?'Project lead updated':record.kind+' saved')
      await cache.invalidateQueries({queryKey:record.kind==='Initiative'?scope:queryKey})
    },
  })
  const tickets=items.filter(i=>i.kind==='ticket')
  const index=new Map(tickets.map(i=>[i.id,i]))
  if(query.isPending)return <p role="status">Loading project updates…</p>
  if(query.isError)return <Button onClick={()=>void query.refetch()}>Retry updates</Button>
  const leadership=query.data.find(row=>row.kind==='Leadership')
  const lead=leadership?.lead??''
  const rows=query.data.filter(r=>r.kind===kind)
  if(draft){
    const valid=recordInput.safeParse(draft)
    const missing=draft.tickets.filter(id=>!index.has(id))
    return <form className="mx-auto max-w-2xl" onSubmit={e=>{
      e.preventDefault()
      if(valid.success&&!save.isPending&&!missing.length)save.mutate(valid.data)
    }}>
      <fieldset className="grid min-w-0 gap-4 rounded-xl border bg-card p-4 text-sm" disabled={save.isPending}>
        <h2 className="font-semibold">{kind} · Visible to everyone with project access</h2>
        {kind==='Initiative'&&<label>Initiative lead<TaskSelect value={draft.lead??''} onChange={e=>edit({...draft,lead:e.target.value||null})}>
          <option value="">Unassigned</option>
          {draft.lead&&!roster.has(draft.lead)&&<option disabled value={draft.lead}>Former editor</option>}
          {[...roster].map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </TaskSelect></label>}
        <label>Title<Input autoFocus required minLength={2} maxLength={120} value={draft.title} onChange={e=>edit({...draft,title:e.target.value})}/></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Status<TaskSelect value={draft.state} onChange={e=>edit({...draft,state:e.target.value})}>
            {recordStates[kind].map(s=><option key={s}>{s}</option>)}
          </TaskSelect></label>
          <label>Date (optional)<Input type="date" value={draft.date??''} onChange={e=>edit({...draft,date:e.target.value||null})}/></label>
        </div>
        <label>{kind==='Release'?'Changelog':'Notes'}<TaskTextarea rows={5} maxLength={2000} value={draft.notes} placeholder="Summarize the update without sensitive details…" onChange={e=>edit({...draft,notes:e.target.value})}/></label>
        <details><summary className="control-focus cursor-pointer">Linked issues · {draft.tickets.length}/30</summary>
          <div className="max-h-56 overflow-auto">{tickets.map(t=><label key={t.id} className="flex gap-2 py-2 wrap-anywhere">
            <input type="checkbox" checked={draft.tickets.includes(t.id)} disabled={draft.tickets.length>=30&&!draft.tickets.includes(t.id)}
              onChange={e=>edit({...draft,tickets:e.target.checked?[...draft.tickets,t.id]:draft.tickets.filter(id=>id!==t.id)})}/>
            {reference(t.id,t.issueNumber,t.issueKey)} {t.title}
          </label>)}</div>
        </details>
        {!!missing.length && <Button type="button" variant="outline" onClick={()=>edit({...draft,tickets:draft.tickets.filter(id=>index.has(id))})}>Unlink {missing.length} unavailable issues</Button>}
        {save.isError && <p role="alert">{save.error.message}</p>}
        <div className="flex gap-2"><Button disabled={!valid.success||!!missing.length}>{save.isPending?'Saving…':'Save'}</Button>
          <Button type="button" variant="ghost" onClick={()=>edit(undefined)}>Cancel</Button></div>
      </fieldset>
    </form>
  }
  return <section className="grid gap-3 text-sm">
    <div className="flex flex-wrap items-center gap-2 border-b pb-3">
      <span>Project lead</span>
      {owner?<TaskSelect aria-label="Project lead" disabled={save.isPending} value={lead} onChange={e=>{
        const value=e.target.value
        save.reset()
        save.mutate({kind:'Leadership',title:'Project lead',notes:'',tickets:[],date:null,
          state:value?'Assigned':'Unassigned',lead:value||null,id:leadership?.id??crypto.randomUUID(),revision:leadership?.revision??0})
      }}>
        <option value="">Unassigned</option>
        {lead&&!roster.has(lead)&&<option value={lead} disabled>Former editor</option>}
        {[...roster].map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </TaskSelect>:<span>{lead?roster.get(lead)??'Former editor':'Unassigned'}</span>}
      {save.isError&&<p role="alert">{save.error.message}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-1">
      {categories.map(c=><Button size="sm" variant={!activity && c===kind?'secondary':'ghost'} key={c} aria-pressed={!activity && kind===c} onClick={()=>{toggle(false);change(c)}}>{c==='Health'?'Health updates':c==='Request'?'Customer requests':c+'s'}</Button>)}
      <Button size="sm" variant={activity?'secondary':'ghost'} aria-pressed={activity} onClick={()=>toggle(true)}>Activity</Button>
      {!activity && <Button className="ml-auto" size="sm" onClick={()=>{
        save.reset()
        edit({kind,id:crypto.randomUUID(),title:'',notes:'',tickets:[],date:null,state:recordStates[kind][0],revision:0})
      }}>New {kind==='Health'?'update':kind.toLowerCase()}</Button>}
    </div>
    {activity ? feed.isPending?<p role="status">Loading activity…</p>:feed.isError?<Button onClick={()=>void feed.refetch()}>Retry activity</Button>:<>
      <h3 className="font-medium">Last 7 days · First recorded completions</h3>
      <div className="rounded-lg border bg-muted p-4">
        {feed.data.metrics.completed} completed · {feed.data.metrics.points} points · {feed.data.metrics.hours==null?'No recorded cycle times':
          feed.data.metrics.hours+' hours on average from first start to completion ('+feed.data.metrics.measured+' measured)'}
      </div>
      <Throughput weeks={feed.data.weeks}/>
      <h3 className="font-medium">Recent issue changes · Latest 50</h3>
      {!feed.data.recent.length && <p>No changes recorded yet.</p>}
      {feed.data.recent.map(event=>{
        const issue=index.get(event.item)
        return <div key={event.id} className="flex flex-wrap items-center gap-2 border-b py-2">
          <time className="text-xs text-muted-foreground">{new Date(event.at).toLocaleString()}</time>
          {issue && <button className="control-focus text-primary wrap-anywhere hover:underline" onClick={()=>open(issue)}>{issue.title}</button>}
          {event.mine?'You':'Member'} · {event.changed.join(', ').replaceAll('_',' ')}
          {event.changed.includes('status') && (' · '+event.before+' → '+event.after).replaceAll('_',' ')}
        </div>
      })}
    </>:<>
    {!rows.length && <p className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">No entries yet. Add one and link project issues.</p>}
    {rows.map(row=><article className="grid gap-2 rounded-xl border bg-card p-4" key={row.id}>
      <header className="flex flex-wrap items-center gap-3"><h3 className="font-medium wrap-anywhere">{row.title}</h3>
        <span className="rounded-full bg-muted px-2 py-1 text-xs">{row.state}</span>{row.date}
        <Button className="ml-auto" size="sm" variant="ghost" onClick={()=>{save.reset();edit(row)}}>Edit</Button>
      </header>
      {row.kind==='Initiative'&&<div className="flex flex-wrap gap-3 text-muted-foreground">
        <span>Lead · {row.lead?roster.get(row.lead)??'Former editor':'Unassigned'}</span>
        <span>{row.tickets.filter(id=>index.get(id)?.status==='done').length} of {row.tickets.length} linked issues completed</span>
      </div>}
      <p className="whitespace-pre-wrap wrap-anywhere">{row.notes}</p>
      {row.tickets.map(id=>{
        const issue=index.get(id)
        return issue?<button key={id} className="control-focus text-left text-primary wrap-anywhere hover:underline" onClick={()=>open(issue)}>{reference(id,issue.issueNumber,issue.issueKey)} · {issue.title}</button>:<span key={id}>Issue unavailable</span>
      })}
    </article>)}
    </>}
  </section>
}

function Throughput({weeks}:{weeks:ProjectActivity['weeks']}){
  const [metric,setMetric]=useState<'completed'|'points'>('completed')
  const max=Math.max(1,...weeks.map(w=>w[metric]))
  return <section className="space-y-3 rounded-xl border bg-card p-4" aria-label="Throughput trend">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-medium">Delivery over eight weeks</h3>
      <div className="flex gap-1">
        {(['completed','points'] as const).map(key=><Button key={key} size="sm" variant={metric===key?'secondary':'ghost'}
          aria-pressed={metric===key} onClick={()=>setMetric(key)}>{key==='completed'?'Completed':'Points'}</Button>)}
      </div>
    </div>
    <ol className="grid grid-cols-8 gap-1 text-center text-xs tabular-nums">
      {weeks.map((week,i)=>{
        const ago=weeks.length-1-i
        return <li key={ago} className="grid gap-1">
          <span className="sr-only">{ago?ago+' weeks ago':'Last seven days'} · {metric} </span>
          {week[metric]}
          <div aria-hidden className="flex h-20 items-end justify-center border-b">
            <div className={'w-3/5 max-w-12 rounded-t '+(ago?'bg-primary/60':'bg-primary')}
              style={{height:100*week[metric]/max+'%'}}/>
          </div>
          <span aria-hidden className="text-muted-foreground">{ago?'−'+ago+'w':'Now'}</span>
        </li>
      })}
    </ol>
    <p className="text-xs text-muted-foreground">Each bar covers seven days. Now ends today. Only first recorded completions count. Unestimated work adds zero points.</p>
  </section>
}
