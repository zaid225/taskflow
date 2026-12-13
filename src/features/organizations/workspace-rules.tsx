import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { taskStatuses, taskPriorities, type TaskPriority } from '../../../shared/schemas/tasks'
import { defaultSettings, workflowSettings, type WorkflowSettings } from '../../../shared/schemas/workspace-tools'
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
  if(query.isPending) return <p role="status">Loading workflow…</p>
  if(query.isError) return <Button onClick={()=>void query.refetch()}>Retry workflow</Button>
  const value=draft??query.data
  const {names,labels,rule}=value
  const parsed=workflowSettings.safeParse(value)
  return <fieldset disabled={save.isPending} className="mx-auto grid min-w-0 max-w-3xl gap-6 text-sm">
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Issue workflow</h2>
      <p className="text-muted-foreground">Rename the three project lanes. Completion and progress calculations stay the same.</p>
      <div className="grid gap-3 sm:grid-cols-3">{taskStatuses.map(status=><label key={status}>{defaultSettings.names[status]}
        <Input maxLength={32} value={names[status]} onChange={e=>set({...value,names:{...names,[status]:e.target.value}})}/>
      </label>)}</div>
    </section>
    <section className="space-y-3 border-t pt-5">
      <h2 className="font-semibold">Label groups</h2>
      <p className="text-muted-foreground">Suggest labels in the issue editor. Changes here leave existing issues untouched.</p>
      {labels.map((entry,index)=><div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        {(['group','name'] as const).map(field=><Input key={field} aria-label={field+' '+(index+1)} maxLength={32}
          placeholder={field==='group'?'Group, e.g. Type':'Label, e.g. Bug'} value={entry[field]}
          onChange={e=>set({...value,labels:labels.map((row,i)=>i===index?{...entry,[field]:e.target.value}:row)})}/>)}
        <Button variant="ghost" onClick={()=>set({...value,labels:labels.filter((_,i)=>i!==index)})}>Remove</Button>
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
