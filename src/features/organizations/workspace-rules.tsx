import { TeamRouting } from './team-routing'
import type { OrgProject } from '../../../shared/schemas/project-work'
import { LabelDot } from './workspace-directory'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { issueStatuses, issueNames } from '../../../shared/schemas/issue-workflow'
import { taskPriorities, type TaskPriority } from '../../../shared/schemas/tasks'
import { lanePresets, starterLabels } from './issue-presets'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import { matchingPriority, statusColors, type StatusColor, workflowSettings, type WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { useOrganizationApi } from './use-workspaces'

export function WorkspaceRules({org,userId,team,destinations,section}:{destinations?:OrgProject[];org:string;userId:string;team?:string;section?:string}) {
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const key=['rules',userId,org,team]
  const path='/'+org+(team?'/spaces/'+team:'')+'/rules'
  const query=useQuery({queryKey:key,queryFn:()=>api<WorkflowSettings>(path),gcTime:0})
  const [sample,setSample]=useState('')
  const [draft,set]=useState<WorkflowSettings>()
  const save=useMutation({
    mutationFn:(value:WorkflowSettings)=>api<WorkflowSettings>(path,'PUT',value),
    onSuccess:value=>{
      cache.setQueryData(key,value)
      set(undefined)
      void cache.invalidateQueries({queryKey:['project-work',userId,org]})
      toast.success(team?'Team rules saved':'Workspace rules saved')
    },
  })
  useEffect(()=>{
    if(query.isSuccess && section && ['#statuses','#templates','#labels','#automation'].includes(section))
      document.getElementById(section.slice(1))?.focus()
  },[query.isSuccess,section])
  if(query.isPending) return <p role="status">Loading workflow…</p>
  if(query.isError) return <Button onClick={()=>void query.refetch()}>Retry workflow</Button>
  const value=draft??query.data
  const {labels,rule,templates=[],lanes=[]}=value
  const rules=rule?[rule,...value.additionalRules??[]]:[]
  const updateRules=(list:typeof rules)=>set({...value,rule:list[0]??null,additionalRules:list.length>1?list.slice(1):undefined})
  const names={...issueNames,...value.names}
  const colors={todo:'gray',in_progress:'indigo',done:'green',backlog:'gray',in_review:'amber',cancelled:'rose',...value.colors} as const
  const parsed=workflowSettings.safeParse(value)
  return <fieldset disabled={save.isPending} className="mx-auto grid min-w-0 max-w-3xl gap-6 text-sm">
    <section className="space-y-3">
      <h2 id="statuses" tabIndex={-1} className="scroll-mt-20 text-lg font-semibold">Issue workflow</h2>
      <p className="text-muted-foreground">Customize the names and colors of issue stages. Completion and progress calculations stay the same.</p>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1 accent-primary" checked={!!value.requireResolved}
          onChange={e=>set({...value,requireResolved:e.target.checked})}/>
        Require completed blockers and all non-cancelled sub-issues before marking an issue complete
      </label>
      <div className="flex flex-wrap gap-2">{Object.entries(lanePresets).map(([title,preset])=>
        <Button key={title} type="button" size="sm" variant="outline" onClick={()=>set({...value,names:{...names,...preset}})}>{title}</Button>
      )}</div>
      <div className="grid gap-3 sm:grid-cols-3">{issueStatuses.map(status=><div key={status} className="grid gap-2 rounded-lg border p-3">
        <StatusBadge status={status} color={colors[status]} label={names[status]}/>
        <label>{issueNames[status]}
        <Input maxLength={32} value={names[status]} onChange={e=>set({...value,names:{...names,[status]:e.target.value}})}/>
        </label>
        <TaskSelect aria-label={issueNames[status]+' color'} value={colors[status]}
          onChange={e=>set({...value,colors:{...colors,[status]:e.target.value as StatusColor}})}>
          {statusColors.map(color=><option key={color}>{color}</option>)}
        </TaskSelect>
      </div>)}</div>
    </section>
    {team && <section className="space-y-3 border-t pt-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Custom team statuses</h2>
        <Button size="sm" variant="outline" disabled={lanes.length>=12}
          onClick={()=>set({...value,lanes:[...lanes,{id:crypto.randomUUID(),name:'',color:'indigo',base:'in_progress'}]})}>Add status</Button>
      </div>
      <p className="text-muted-foreground">Choose the stage each status counts toward. Move its issues before changing the stage or removing it.</p>
      {issueStatuses.flatMap(base=>lanes.filter(l=>l.base===base).map((lane,index,group)=>{
        function move(offset:number){
          const other=group[index+offset]
          if(other)set({...value,lanes:lanes.map(l=>l===lane?other:l===other?lane:l)})
        }
        const update=(patch:Partial<typeof lane>)=>set({...value,lanes:lanes.map(l=>l.id===lane.id?{...l,...patch}:l)})
        return <div key={lane.id} className="grid items-end gap-2 rounded-lg border p-3 sm:grid-cols-[2fr_2fr_1fr_auto]">
          <label>Name<Input maxLength={32} value={lane.name} placeholder="QA testing" onChange={e=>update({name:e.target.value})}/></label>
          <label>Counts toward<TaskSelect value={lane.base} onChange={e=>update({base:e.target.value as typeof lane.base})}>
            {issueStatuses.map(s=><option key={s} value={s}>{names[s]}</option>)}
          </TaskSelect></label>
          <label>Color<TaskSelect value={lane.color} onChange={e=>update({color:e.target.value as StatusColor})}>
            {statusColors.map(c=><option key={c}>{c}</option>)}
          </TaskSelect></label>
          <div className="flex items-center">
            <Button size="sm" variant="ghost" aria-label={'Move '+lane.name+' up'} disabled={!index} onClick={()=>move(-1)}>↑</Button>
            <Button size="sm" variant="ghost" aria-label={'Move '+lane.name+' down'} disabled={index===group.length-1} onClick={()=>move(1)}>↓</Button>
          <Button variant="ghost" aria-label={'Remove status '+(lane.name||index+1)} onClick={()=>set({...value,lanes:lanes.filter(l=>l.id!==lane.id)})}>Remove</Button></div>
        </div>
      }))}
    </section>}
    <section className="space-y-3 border-t pt-5">
      <div className="flex items-center justify-between">
        <h2 id="templates" tabIndex={-1} className="scroll-mt-20 font-semibold">Issue templates</h2>
        <Button variant="outline" size="sm" disabled={templates.length>=8}
          onClick={()=>set({...value,templates:[...templates,{name:'',body:''}]})}>Add template</Button>
      </div>
      <p className="text-muted-foreground">Everyone in this {team?'team':'workspace'} can use these when an issue description is empty.</p>
      {templates.map((entry,index)=>{
        const update=(patch:Partial<typeof entry>)=>set({...value,templates:templates.map((t,i)=>i===index?{...entry,...patch}:t)})
        return <div key={index} className="grid gap-2 rounded-lg border p-3">
          <label>Template name<Input maxLength={32} value={entry.name} placeholder="Release checklist" onChange={e=>update({name:e.target.value})}/></label>
          <label>Description<textarea className="control-focus block min-h-28 w-full rounded-md border bg-background p-2" maxLength={2000}
            placeholder="Outline the goal, steps and acceptance criteria…" value={entry.body} onChange={e=>update({body:e.target.value})}/></label>
          <Button className="justify-self-end" variant="ghost" onClick={()=>set({...value,templates:templates.filter((_,i)=>i!==index)})}>Remove template</Button>
        </div>
      })}
    </section>
    <section className="space-y-3 border-t pt-5">
      <h2 id="labels" tabIndex={-1} className="scroll-mt-20 font-semibold">Label groups</h2>
      <p className="text-muted-foreground">Suggest labels in the issue editor. Changes here leave existing issues untouched.</p>
      <details>
        <summary className="control-focus cursor-pointer">Built-in labels</summary>
        <div className="my-3 flex flex-wrap gap-2">{starterLabels.map(entry=>
          <Button key={entry.name} type="button" size="sm" variant="outline" className="rounded-full"
            disabled={labels.length>=32||labels.some(l=>l.name.toLowerCase()===entry.name.toLowerCase())}
            onClick={()=>set({...value,labels:[...labels,entry]})}>
            <LabelDot name={entry.name}/>Customize {entry.name}
          </Button>)}</div>
        A custom label with the same name takes precedence.
      </details>
      {labels.map((entry,index)=><div key={index} className="grid gap-2 rounded-lg border bg-card p-3 sm:grid-cols-[1fr_1fr_8rem_auto]">
        {(['group','name'] as const).map(field=><Input key={field} aria-label={field+' '+(index+1)} maxLength={32}
          placeholder={field==='group'?'Group, e.g. Type':'Label, e.g. Bug'} value={entry[field]}
          onChange={e=>set({...value,labels:labels.map((row,i)=>i===index?{...entry,[field]:e.target.value}:row)})}/>)}
        <TaskSelect aria-label={'Label color '+(index+1)} value={entry.color??''}
          onChange={e=>set({...value,labels:labels.map((row,i)=>i===index?{...entry,color:statusColors.find(c=>c===e.target.value)}:row)})}>
          <option value="">Automatic</option>
          {statusColors.map(color=><option key={color}>{color}</option>)}
        </TaskSelect>
        <Button variant="ghost" onClick={()=>set({...value,labels:labels.filter((_,i)=>i!==index)})}>Remove</Button>
        <Input className="sm:col-span-full" aria-label={'Label description '+(index+1)} placeholder="Describe when to use this label…" maxLength={120}
          value={entry.description??''} onChange={e=>set({...value,labels:labels.map((row,i)=>i===index?{...entry,description:e.target.value}:row)})}/>
      </div>)}
      <Button variant="outline" disabled={labels.length>=32} onClick={()=>set({...value,labels:[...labels,{group:'',name:''}]})}>Add label</Button>
    </section>
    <section className="space-y-3 border-t pt-5">
      <h2 id="automation" tabIndex={-1} className="scroll-mt-20 font-semibold">Automation</h2>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!rule}
        onChange={e=>updateRules(e.target.checked?[{contains:'',priority:'high'}]:[])}/>Set priority on new tickets, including GitHub imports</label>
      {rule && <>
        <p className="text-xs text-muted-foreground">The first matching phrase wins. Capitalization is ignored.</p>
        {rules.map((entry,index)=>{
          const change=(patch:Partial<typeof entry>)=>updateRules(rules.map((r,i)=>i===index?{...r,...patch}:r))
          return <fieldset key={index} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2">
            <legend className="px-1 text-xs">Rule {index+1}</legend>
            <label>When the title contains<Input maxLength={32} placeholder="e.g. outage" value={entry.contains}
              onChange={e=>change({contains:e.target.value})}/></label>
            <label>Set priority to<TaskSelect value={entry.priority} onChange={e=>change({priority:e.target.value as TaskPriority})}>
              {taskPriorities.map(p=><option key={p}>{p}</option>)}
            </TaskSelect></label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!entry.routeToOwner} onChange={e=>change({routeToOwner:e.target.checked})}/>
              Assign matches to workspace owner
            </label>
            <div className="flex gap-2">
              {index>0&&<Button type="button" size="sm" variant="outline" onClick={()=>{
                const next=rules.slice()
                next.splice(index,1)
                next.splice(index-1,0,entry)
                updateRules(next)
              }}>Move up</Button>}
              <Button type="button" size="sm" variant="ghost" onClick={()=>updateRules(rules.filter((_,i)=>i!==index))}>Remove rule</Button>
            </div>
          </fieldset>
        })}
        <Button type="button" variant="outline" disabled={rules.length>=8} onClick={()=>updateRules([...rules,{contains:'',priority:'medium'}])}>Add priority rule</Button>
        <label className="grid gap-1">Test a title<Input value={sample} maxLength={160} placeholder="Try a ticket title without saving" onChange={e=>setSample(e.target.value)}/></label>
        {sample.trim()&&parsed.success&&<output>Priority · {matchingPriority(parsed.data,sample)??'Unchanged'}</output>}
      </>}
    </section>
    {team&&destinations&&<TeamRouting teams={destinations} routes={value.routes??[]} change={routes=>set({...value,routes})}/>}
    {!parsed.success && <p role="alert">{parsed.error.issues[0].message}</p>}
    {save.isError && <p role="alert">{save.error.message}</p>}
    <div className="flex gap-2">
      <Button disabled={!draft || !parsed.success} onClick={()=>{if(parsed.success) save.mutate(parsed.data)}}>{save.isPending?'Saving…':'Save rules'}</Button>
      <Button variant="ghost" disabled={!draft} onClick={()=>{set(undefined);save.reset();void query.refetch()}}>Discard changes</Button>
    </div>
  </fieldset>
}
