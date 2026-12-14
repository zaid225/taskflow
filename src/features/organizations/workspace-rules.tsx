import { LabelDot } from './workspace-directory'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { taskStatuses, taskPriorities, type TaskPriority } from '../../../shared/schemas/tasks'
import { lanePresets, starterLabels } from './issue-presets'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import { statusColors, defaultSettings, workflowSettings, type WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { useOrganizationApi } from './use-workspaces'

export function WorkspaceRules({org,userId}:{org:string;userId:string}) {
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const key=['rules',userId,org]
  const path='/'+org+'/rules'
  const query=useQuery({queryKey:key,queryFn:()=>api<WorkflowSettings>(path),gcTime:0})
  const [draft,set]=useState<WorkflowSettings>()
  const save=useMutation({
    mutationFn:(value:WorkflowSettings)=>api<WorkflowSettings>(path,'PUT',value),
    onSuccess:value=>{
      cache.setQueryData(key,value)
      set(undefined)
      void cache.invalidateQueries({queryKey:['project-work',userId,org]})
      toast.success('Workspace rules saved')
    },
  })
  useEffect(()=>{
    if(query.isSuccess && location.hash==='#labels') document.getElementById('labels')?.focus()
  },[query.isSuccess])
  if(query.isPending) return <p role="status">Loading workflow…</p>
  if(query.isError) return <Button onClick={()=>void query.refetch()}>Retry workflow</Button>
  const value=draft??query.data
  const {names,labels,rule}=value
  const colors=value.colors??{todo:'gray',in_progress:'indigo',done:'green'} as const
  const parsed=workflowSettings.safeParse(value)
  return <fieldset disabled={save.isPending} className="mx-auto grid min-w-0 max-w-3xl gap-6 text-sm">
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Issue workflow</h2>
      <p className="text-muted-foreground">Rename the three project lanes. Completion and progress calculations stay the same.</p>
      <div className="flex flex-wrap gap-2">{Object.entries(lanePresets).map(([title,preset])=>
        <Button key={title} type="button" size="sm" variant="outline" onClick={()=>set({...value,names:preset})}>{title}</Button>
      )}</div>
      <div className="grid gap-3 sm:grid-cols-3">{taskStatuses.map(status=><div key={status} className="grid gap-2 rounded-lg border p-3">
        <StatusBadge status={status} color={colors[status]} label={names[status]}/>
        <label>{defaultSettings.names[status]}
        <Input maxLength={32} value={names[status]} onChange={e=>set({...value,names:{...names,[status]:e.target.value}})}/>
        </label>
        <TaskSelect aria-label={defaultSettings.names[status]+' color'} value={colors[status]}
          onChange={e=>set({...value,colors:{...colors,[status]:e.target.value}})}>
          {statusColors.map(color=><option key={color}>{color}</option>)}
        </TaskSelect>
      </div>)}</div>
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
      <h2 className="font-semibold">Automation</h2>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!rule}
        onChange={e=>set({...value,rule:e.target.checked?{contains:'',priority:'high'}:null})}/>Set priority on new tickets, including GitHub imports</label>
      {rule && <div className="grid gap-3 sm:grid-cols-2">
        <label>When the title contains<Input maxLength={32} placeholder="e.g. outage" value={rule.contains}
          onChange={e=>set({...value,rule:{...rule,contains:e.target.value}})}/></label>
        <label>Set priority to<TaskSelect value={rule.priority} onChange={e=>set({...value,rule:{...rule,priority:e.target.value as TaskPriority}})}>
          {taskPriorities.map(p=><option key={p}>{p}</option>)}
        </TaskSelect></label>
      </div>}
    </section>
    {!parsed.success && <p role="alert">{parsed.error.issues[0].message}</p>}
    {save.isError && <p role="alert">{save.error.message}</p>}
    <div className="flex gap-2">
      <Button disabled={!draft || !parsed.success} onClick={()=>{if(parsed.success) save.mutate(parsed.data)}}>{save.isPending?'Saving…':'Save rules'}</Button>
      <Button variant="ghost" disabled={!draft} onClick={()=>{set(undefined);save.reset();void query.refetch()}}>Discard changes</Button>
    </div>
  </fieldset>
}
