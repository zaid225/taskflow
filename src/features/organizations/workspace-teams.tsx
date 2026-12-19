import { useSpaces } from './use-workspaces'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { UsersRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { useOrganizationApi, useProjects } from './use-workspaces'
import type { Directory, TeamAction, WorkspaceTeam } from '../../../shared/schemas/organizations'

export function WorkspaceTeams({directory,initialTeam}:{directory:Directory;initialTeam?:string|null}) {
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const {id,ownerId,people}=directory
  const spaces=useSpaces(id,ownerId)
  const key=['teams',ownerId,id]
  const path='/'+id+'/teams'
  const query=useQuery({queryKey:key,queryFn:()=>api<WorkspaceTeam[]|null>(path),gcTime:0})
  const projects=useProjects(query.data?id:undefined)
  const [selected,set]=useState<WorkspaceTeam|null>()
  const draft=selected===undefined?query.data?.find(t=>t.id===initialTeam):selected
  const [search,filter]=useState('')
  const [project,choose]=useState('')
  const save=useMutation({
    mutationFn:(action:TeamAction)=>api<void>(path,'POST',action),
    onSuccess:async(_,input)=>{
      set(null)
      await Promise.all([cache.invalidateQueries({queryKey:key}),cache.invalidateQueries({queryKey:['project-work',ownerId,id]})])
      toast.success(input.action==='grant'?'Project access granted':input.action==='delete'?'Team deleted':'Team saved')
    },
  })
  function edit(team?:WorkspaceTeam){
    save.reset()
    choose('')
    filter('')
    set(team??null)
  }
  if(query.isPending)return <p role="status">Loading teams…</p>
  if(query.isError)return <Button onClick={()=>void query.refetch()}>Retry teams</Button>
  if(!query.data)return null
  const invalidPrefix=draft?.space&&(!/^[A-Z]{2,6}$/.test(draft.space.prefix)||draft.space.prefix==='TF')
  const original=query.data.find(t=>t.id===draft?.id)
  const duplicate=draft?.space && query.data.some(t=>t.id!==draft.id && t.space?.prefix===draft.space?.prefix)
  const matches=people.filter(person=>person.userId.toLowerCase().includes(search.trim().toLowerCase()))
  const existing=draft?.id?{id:draft.id,revision:draft.revision}:undefined
  const dirty=original!==draft
  const target=projects.data?.find(p=>p.id===project)
  return <fieldset disabled={save.isPending} className="min-w-0 space-y-3 border-b pb-4 text-sm">
    <div className="flex items-center gap-2"><UsersRound className="size-4"/><h2 className="font-semibold">Teams</h2>
      {!draft && <Button className="ml-auto" size="sm" variant="outline" disabled={spaces.isPending||spaces.isError} onClick={()=>edit({id:'',revision:0,name:'',members:[],
        space:spaces.data?{prefix:'',private:true,guests:[],managers:[]}:undefined})}>New team</Button>}
    </div>
    {spaces.isError && <Button onClick={()=>void spaces.refetch()}>Retry access settings</Button>}
    <p className="text-muted-foreground">Team spaces sync editor access with membership. Grants copied to other projects stay until revoked there.</p>
    {!draft? <div className="flex flex-wrap gap-2">{query.data.map(t=>
      <Button key={t.id} className="max-w-full" variant="secondary" onClick={()=>edit(t)}><span className="truncate">{t.name}</span> · {t.space?(t.space.private?'Private':'Workspace'):'Roster'} · {t.members.length+(t.space?.guests.length??0)}</Button>)}</div>:
      <div className="grid gap-3 rounded-xl border p-4">
        <label>Team name<Input value={draft.name} maxLength={64} placeholder="Engineering" onChange={e=>set({...draft,name:e.target.value})}/></label>
        {spaces.data && !original?.space && <label>Team type
          <TaskSelect value={draft.space?'space':'roster'} onChange={e=>{
            if(e.target.value==='roster' && (draft.space?.guests.length||draft.space?.managers?.length) &&
              !window.confirm('Remove guest and manager roles from this draft? Managers will remain roster members.'))return
            set({...draft,space:e.target.value==='space'?{private:true,guests:[],managers:[],prefix:''}:undefined})
          }}>
            <option value="space">Team space with issues and cycles</option>
            <option value="roster">Member roster only</option>
          </TaskSelect>
        </label>}
        {draft.space && <label>Permanent team prefix<Input disabled={!!original?.space}
          placeholder="ENG" maxLength={6} value={draft.space.prefix}
          onChange={e=>set({...draft,space:{...draft.space!,prefix:e.target.value.toUpperCase()}})}/>
          <span className="text-xs text-muted-foreground">Use 2–6 letters except TF. Issues will use keys like {draft.space.prefix||'ENG'}-1.</span></label>}
        {invalidPrefix && draft.space?.prefix && <p role="alert">Choose 2–6 letters. TF is reserved.</p>}
        {duplicate && <p role="alert">Another team uses this prefix.</p>}
        {draft.space && <p className="text-xs text-muted-foreground">Editors can update issues. Workflow managers can also change team statuses, labels and rules. Guests see titles, numbers and statuses only. The workspace owner always has access.</p>}
        {draft.space && <label><input type="checkbox" checked={draft.space.private} onChange={e=>set({...draft,space:{...draft.space!,private:e.target.checked}})}/> Private team · otherwise all workspace members can preview titles and statuses</label>}
        {draft.space && <p className="text-xs font-medium" role="status">
          {draft.space.private?'Invite only':'Workspace preview'} · {draft.members.length-(draft.space.managers?.length??0)} editors · {draft.space.managers?.length??0} managers · {draft.space.guests.length} guests
        </p>}
        {!!people.length && <Input type="search" aria-label="Find workspace members" placeholder="Find a member…" value={search} onChange={e=>filter(e.target.value)}/>}
        {!!people.length && !matches.length && <p>No matching members.</p>}
        <div className="max-h-48 overflow-auto">
          {!people.length && <p>Invite members below to add them to a team.</p>}
          {matches.map(m=><label key={m.id} className="flex items-center gap-2 py-2 break-all">
            {draft.space?<TaskSelect aria-label={'Role for '+m.userId} className="max-w-44" value={draft.space.managers?.includes(m.id)?'Workflow manager':draft.members.includes(m.id)?'Editor':draft.space.guests.includes(m.id)?'Guest':'None'} onChange={e=>{
              const role=e.target.value
              set({...draft,members:[...draft.members.filter(v=>v!==m.id),...(role==='Editor'||role==='Workflow manager'?[m.id]:[])],
                space:{...draft.space!,
                  managers:[...(draft.space!.managers??[]).filter(v=>v!==m.id),...(role==='Workflow manager'?[m.id]:[])],
                  guests:[...draft.space!.guests.filter(v=>v!==m.id),...(role==='Guest'?[m.id]:[])]}})
            }}><option>None</option><option>Guest</option><option>Editor</option><option>Workflow manager</option></TaskSelect>:<input type="checkbox" checked={draft.members.includes(m.id)} onChange={e=>set({...draft,members:e.target.checked?[...draft.members,m.id]:draft.members.filter(v=>v!==m.id)})}/>}
            {m.userId}
          </label>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={invalidPrefix||duplicate||spaces.isError||spaces.isPending||(draft.space?.guests.length??0)>100||!dirty||draft.name.trim().length<2||draft.members.length>100}
            onClick={()=>{
              if(draft.space && !draft.space.private && original?.space?.private!==false &&
                !window.confirm('Allow every workspace member to see issue titles, numbers and statuses?'))return
              save.mutate({action:'save',existing,name:draft.name,members:draft.members,space:draft.space})
            }}>Save team</Button>
          <Button variant="outline" onClick={()=>edit()}>Close</Button>
          {existing && !draft.space && <Button variant="destructive" onClick={()=>{
            if(window.confirm('Delete this team? Project grants will remain.'))save.mutate({action:'delete',...existing})
          }}>Delete team</Button>}
        </div>
        {existing && !dirty && draft.members.length>0 && <>
          <label>Grant editor access<TaskSelect value={project} onChange={e=>choose(e.target.value)}>
            <option value="">Choose project…</option>
            {projects.data?.filter(p=>!spaces.data?.some(s=>s.id===p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </TaskSelect></label>
          {projects.isError && <Button onClick={()=>void projects.refetch()}>Retry projects</Button>}
          <Button className="justify-self-start" disabled={!target} onClick={()=>{
            if(target && window.confirm('Grant editor access to '+target.name+' for all '+draft.members.length+' listed members?'))
              save.mutate({action:'grant',...existing,project})
          }}>Grant access</Button>
        </>}
      </div>}
    {save.isPending && <p role="status">Saving…</p>}
    {save.isError && <p role="alert">{save.error.message} <Button variant="ghost" onClick={()=>void query.refetch()}>Reload teams</Button></p>}
  </fieldset>
}
