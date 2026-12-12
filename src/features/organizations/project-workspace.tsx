import {useState} from 'react'
import {useSearchParams} from 'react-router'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import {Input} from '@/components/ui/input'
import {Button} from '@/components/ui/button'
import {TaskSelect} from '@/features/tasks/components/task-fields'
import {StatusBadge} from '@/features/tasks/components/task-badges'
import {statusLabels} from '@/features/tasks/data/task-order'
import {taskStatuses,type TaskStatus} from '../../../shared/schemas/tasks'
import {workKinds,type OrgProject,type ProjectContents} from '../../../shared/schemas/project-work'
import type {Directory} from '../../../shared/schemas/organizations'

type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>
function StatusControl({status,label,onChange}:{status:TaskStatus;label:string;onChange?:(status:TaskStatus)=>void}){
  return <div className="flex flex-wrap items-center gap-2"><StatusBadge status={status}/>{onChange &&
    <TaskSelect aria-label={label} value={status} className="w-auto" onChange={e=>onChange(e.target.value as TaskStatus)}>
      {taskStatuses.map(s=><option key={s} value={s}>{statusLabels[s]}</option>)}</TaskSelect>}</div>
}

export function ProjectWorkspace({directory,userId,api}:{directory:Directory;userId:string;api:Api}){
  const [params,setParams]=useSearchParams()
  const org=directory.id
  const path='/'+org+'/projects'
  const scope=['project-work',userId,org]
  const owner=directory.ownerId===userId
  const cache=useQueryClient()
  const list=useQuery({queryKey:[...scope,'list'],queryFn:()=>api<OrgProject[]>(path),retry:false,staleTime:0,gcTime:0,refetchInterval:15000})
  const projects=list.isSuccess?list.data:[]
  const selected=params.get('project')??projects.find(p=>p.id===org)?.id??projects[0]?.id
  const project=projects.find(p=>p.id===selected)
  const select=(id:string)=>setParams(prev=>{const next=new URLSearchParams(prev);next.set('project',id);return next})
  const [name,setName]=useState('')
  const [key,setKey]=useState(()=>crypto.randomUUID())
  const create=useMutation({mutationFn:()=>api<OrgProject>(path,'POST',{id:key,name}),onSuccess:async saved=>{
    setName('');setKey(crypto.randomUUID());await cache.invalidateQueries({queryKey:scope});select(saved.id)
  }})
  return <section className="my-4 space-y-3 rounded-xl border bg-card p-4"><h2 className="text-lg font-semibold">Projects</h2>
    {list.isError && <Button variant="outline" onClick={()=>void list.refetch()}>Retry loading projects</Button>}
    {list.isPending && <p role="status">Loading projects…</p>}
    {owner && <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();create.mutate()}}>
      <label>Project name<Input placeholder="e.g. Mobile launch" maxLength={100} value={name} onChange={e=>{setName(e.target.value);setKey(crypto.randomUUID())}}/></label>
      <Button disabled={create.isPending||name.trim().length<2}>Create project</Button></form>}
    {create.isError && <p role="alert">{create.error.message}</p>}
    {projects.length>0 && <label className="grid gap-1">Active project<TaskSelect value={project?.id??''} onChange={e=>select(e.target.value)}>
      {!project && <option value="">Choose an available project</option>}{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</TaskSelect></label>}
    {list.isSuccess && !project && <p>No accessible project selected.</p>}
    {project && <ProjectPanel key={project.id} {...{project,api,owner,directory,userId}}/>}
  </section>
}

function ProjectPanel({project,api,owner,directory,userId}:{project:OrgProject;api:Api;owner:boolean;directory:Directory;userId:string}){
  const cache=useQueryClient()
  const scope=['project-work',userId,directory.id]
  const path='/'+directory.id+'/projects/'+project.id
  const details=useQuery({queryKey:[...scope,project.id],queryFn:()=>api<ProjectContents>(path),retry:false,gcTime:0,refetchInterval:15000})
  const [kind,setKind]=useState<typeof workKinds[number]>('ticket')
  const [title,setTitle]=useState('')
  const [id,setId]=useState(()=>crypto.randomUUID())
  const save=useMutation({mutationFn:(work:()=>Promise<void>)=>work(),onSettled:()=>cache.invalidateQueries({queryKey:scope})})
  if(details.isError)return <Button variant="outline" onClick={()=>void details.refetch()}>Project unavailable · Retry</Button>
  if(details.isPending)return <p role="status">Loading project…</p>
  return <fieldset disabled={save.isPending} className="space-y-3"><legend className="font-semibold">{project.name}</legend>
    <StatusControl label="Project status" status={project.status} onChange={owner?s=>save.mutate(()=>api(path,'PATCH',{status:s})):undefined}/>
    {owner && directory.people.length>0 && <details><summary>Project editors</summary>{directory.people.map(m=><label key={m.id} className="flex gap-2 py-1">
      <input type="checkbox" checked={details.data.members.includes(m.id)} onChange={e=>{const grant=e.target.checked;save.mutate(()=>api(path+'/members','PUT',{member:m.id,grant}))}}/>{m.userId}</label>)}</details>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();save.mutate(async()=>{
      await api(path+'/items','POST',{id,kind,title});setTitle('');setId(crypto.randomUUID())
    })}}>
      <label>Type<TaskSelect value={kind} onChange={e=>{setKind(e.target.value as typeof kind);setId(crypto.randomUUID())}}>{workKinds.map(k=><option key={k}>{k}</option>)}</TaskSelect></label>
      <label>Title<Input value={title} maxLength={160} placeholder="Enter a title" onChange={e=>{setTitle(e.target.value);setId(crypto.randomUUID())}}/></label>
      <Button disabled={title.trim().length<3}>Add {kind}</Button></form>
    {!details.data.items.length && <p className="text-sm text-muted-foreground">No tickets, sprints or epics yet.</p>}
    <ul className="divide-y">{details.data.items.map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="min-w-0 break-words"><small className="block capitalize text-muted-foreground">{item.kind}</small>{item.title}</span>
      <StatusControl status={item.status} label={'Status for '+item.title} onChange={s=>save.mutate(()=>api(path+'/items/'+item.id,'PATCH',{status:s}))}/></li>)}</ul>
    {save.isError && <p role="alert">{save.error.message}</p>}
  </fieldset>
}
