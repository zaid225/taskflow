import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { matchRoute, type RoutingRule } from '../../../shared/schemas/workspace-tools'
import type { OrgProject } from '../../../shared/schemas/project-work'

interface Props {
  teams:OrgProject[]
  routes:RoutingRule[]
  change:(routes:RoutingRule[])=>void
}

export function TeamRouting({teams,routes,change}:Props){
  const [title,setTitle]=useState('')
  const [labels,setLabels]=useState('')
  const match=matchRoute(routes,title,labels.split(','))
  return <section className="space-y-3 border-t pt-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Route new issues</h2>
      <Button variant="outline" size="sm" disabled={!teams.length||routes.length>=8}
        onClick={()=>change([...routes,{field:'title',value:'',destination:teams[0].id}])}>Add route</Button>
    </div>
    <p className="text-muted-foreground">The first matching team the author can edit receives the issue. Its workflow applies. Imports and schedules stay here.</p>
    {!teams.length&&<p>Create another team to start routing.</p>}
    {routes.map((route,index)=>{
      const update=(patch:Partial<RoutingRule>)=>change(routes.map((r,i)=>i===index?{...r,...patch}:r))
      return <fieldset key={index} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-3">
        <legend className="px-1 text-xs">Route {index+1}</legend>
        <label>Match<TaskSelect value={route.field} onChange={e=>update({field:e.target.value==='title'?'title':'label'})}>
          <option value="title">Title contains</option><option value="label">Label equals</option>
        </TaskSelect></label>
        <label>Value<Input maxLength={32} placeholder={route.field==='title'?'e.g. checkout':'e.g. Bug'} value={route.value} onChange={e=>update({value:e.target.value})}/></label>
        <label>Destination team<TaskSelect value={route.destination} onChange={e=>update({destination:e.target.value})}>
          {!teams.some(t=>t.id===route.destination)&&<option value={route.destination}>Unavailable</option>}
          {teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
        </TaskSelect></label>
        <div className="flex gap-2 sm:col-span-full">
          {index>0&&<Button size="sm" variant="outline" onClick={()=>{
            const next=routes.slice()
            next.splice(index,1)
            next.splice(index-1,0,route)
            change(next)
          }}>Move earlier</Button>}
          <Button size="sm" variant="ghost" onClick={()=>change(routes.filter((_,i)=>i!==index))}>Remove route</Button>
        </div>
      </fieldset>
    })}
    {!!routes.length&&<div className="grid gap-2 rounded-lg bg-muted p-3 sm:grid-cols-2">
      <label>Test issue title<Input value={title} onChange={e=>setTitle(e.target.value)} maxLength={160}/></label>
      <label>Test labels<Input placeholder="Separate with commas" value={labels} onChange={e=>setLabels(e.target.value)}/></label>
      <output className="sm:col-span-full">Your destination · {teams.find(t=>t.id===match?.destination)?.name??'This team'}</output>
    </div>}
  </section>
}
