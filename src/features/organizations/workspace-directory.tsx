import { useState } from 'react'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { labelOptions } from './issue-presets'
import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { Box, GitPullRequest } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import type { WorkspaceIssue } from '../../../shared/schemas/project-work'
import { useProjects } from './use-workspaces'

export function ReviewDirectory({org,search}:{org:string;search:string}) {
  const projects=useProjects(org)
  if(projects.isPending)return <p role="status">Loading projects for reviews…</p>
  if(projects.isError)return <div className="space-y-2">
    <p role="alert">Could not load projects for reviews.</p>
    <Button variant="outline" onClick={()=>void projects.refetch()}>Retry projects</Button>
  </div>
  if(!projects.data.length)return <p>No accessible projects in this workspace.</p>
  const matches=projects.data.filter(project=>project.name.toLowerCase().includes(search.trim().toLowerCase()))
  if(!matches.length)return <p role="status">No projects match your search.</p>
  return <ul aria-label="Projects for GitHub reviews" className="divide-y rounded-lg border">
    {matches.map(project=><li key={project.id}>
      <Link to={'/organizations/'+org+'?'+new URLSearchParams({project:project.id,panel:'GitHub'})}
        className="control-focus flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-muted">
        <GitPullRequest className="size-4 shrink-0 text-primary" aria-hidden="true"/>
        <span className="min-w-0 flex-1 wrap-anywhere font-medium">{project.name}</span>
        <span className="text-xs text-muted-foreground">Open GitHub</span>
      </Link>
    </li>)}
  </ul>
}

const swatches={gray:'bg-slate-500',indigo:'bg-indigo-500',green:'bg-emerald-500',amber:'bg-amber-500',rose:'bg-rose-500',sky:'bg-sky-500',violet:'bg-violet-500'}
export function LabelDot({name,labels}:{name:string;labels?:WorkflowSettings['labels']}) {
  const color=labels?.find(l=>l.name.toLowerCase()===name.toLowerCase())?.color
  const colors=['bg-indigo-500','bg-orange-500','bg-emerald-500','bg-pink-500','bg-sky-500','bg-purple-500']
  const fixed=new Map([['bug','bg-red-500'],['feature','bg-violet-500'],['improvement','bg-blue-500'],['blocked','bg-orange-500']])
  const index=Array.from(name).reduce((n,c)=>n+c.charCodeAt(0),0)%colors.length
  return <span aria-hidden className={'size-2.5 shrink-0 rounded-full '+(color?swatches[color]:fixed.get(name.toLowerCase())??colors[index])}/>
}

type Props={org:string;items:WorkspaceIssue[];search:string}
export function ProjectDirectory({org,items,search}:Props) {
  const projects=useProjects(org)
  const [sort,setSort]=useState('Name')
  const blank={total:0,done:0,high:0,next:''}
  if(projects.isPending) return <p role="status">Loading projects…</p>
  if(projects.isError) return <Button onClick={()=>void projects.refetch()}>Retry projects</Button>
  const totals=new Map<string,typeof blank>()
  for(const item of items) {
    if(item.kind!=='ticket'||item.status==='cancelled') continue
    const count=totals.get(item.projectId)??{...blank}
    count.total++
    if(item.status==='done') count.done++
    else {
      if(item.priority==='high') count.high++
      if(item.dueDate && (!count.next || item.dueDate<count.next)) count.next=item.dueDate
    }
    totals.set(item.projectId,count)
  }
  const rows=projects.data.filter(p=>p.name.toLowerCase().includes(search.toLowerCase()))
  rows.sort((a,b)=>{
    const x=totals.get(a.id)??blank
    const y=totals.get(b.id)??blank
    if(sort==='Next due') return (x.next||'9999-99-99').localeCompare(y.next||'9999-99-99')
    if(sort==='High priority') return y.high-x.high
    if(sort==='Open issues') return (y.total-y.done)-(x.total-x.done)
    return a.name.localeCompare(b.name)
  })
  if(!rows.length) return <p>No matching projects.</p>
  return <div className="divide-y text-sm">
    <label className="flex items-center justify-end gap-2 pb-2 text-xs text-muted-foreground">Sort projects
      <TaskSelect className="w-auto" value={sort} onChange={e=>setSort(e.target.value)}>
        {['Name','Next due','High priority','Open issues'].map(name=><option key={name}>{name}</option>)}
      </TaskSelect>
    </label>
    <div className="hidden grid-cols-[minmax(0,1fr)_6rem_6rem_5rem_8rem_7rem] gap-4 px-3 py-2 text-xs text-muted-foreground lg:grid">
      <span>Project</span><span>Next due</span><span>High priority</span><span>Issues</span><span>Completion</span><span>Status</span>
    </div>
    {rows.map(p=>{
      const {total,done,next,high}=totals.get(p.id)??{...blank}
      return <Link key={p.id} to={'/organizations/'+org+'?project='+p.id}
        className="control-focus grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-muted lg:grid-cols-[minmax(0,1fr)_6rem_6rem_5rem_8rem_7rem] lg:gap-4">
        <span className="flex items-center gap-3 font-medium wrap-anywhere"><Box className="size-4 shrink-0 text-primary"/>{p.name}</span>
        <span className="text-xs tabular-nums text-muted-foreground"><span className="lg:sr-only">Next due </span>{next?<time dateTime={next}>{next}</time>:'—'}</span>
        <span className="tabular-nums">{high} <span className="lg:sr-only">high priority</span></span>
        <span className="tabular-nums">{total} <span className="lg:sr-only">issues</span></span>
        <span className="flex items-center gap-2 text-xs tabular-nums">
          {total ? <><progress aria-label={p.name+' completion'} className="h-2 w-20 accent-primary" value={done} max={total}/>{Math.round(done/total*100)}%</> : 'No issues'}
        </span>
        <StatusBadge status={p.status}/>
      </Link>
    })}
  </div>
}

export function LabelDirectory({items,search,select,labels}:Omit<Props,'org'>&{labels?:WorkflowSettings['labels'];select:(name:string)=>void}) {
  const catalog=new Map(labelOptions(labels).map(l=>[l.name.toLowerCase(),l]))
  const counts=new Map([...catalog.values()].map(l=>[l.name,0]))
  for(const item of items) {
    if(item.kind==='ticket') for(const key of new Set(item.labels.map(label=>label.toLowerCase()))) {
      const label=catalog.get(key)?.name??item.labels.find(l=>l.toLowerCase()===key)!
      if(!catalog.has(key)) catalog.set(key,{name:label,group:'Other'})
      counts.set(label,(counts.get(label)??0)+1)
    }
  }
  const [group,setGroup]=useState('')
  const [sort,setSort]=useState('Name')
  const rows=[...counts].filter(([name])=>{
    const entry=catalog.get(name.toLowerCase())
    return (!group||group===entry?.group) &&
      [name,entry?.description,entry?.group].some(text=>text?.toLowerCase().includes(search.toLowerCase()))
  }).sort(([a,x],[b,y])=>(sort==='Most used'?y-x:0)||a.localeCompare(b))
  return <section className="space-y-3 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="mr-auto font-semibold">Issue labels <span className="text-muted-foreground">{rows.length}</span></h3>
      <TaskSelect aria-label="Label group" className="w-auto max-w-44" value={group} onChange={e=>setGroup(e.target.value)}>
        <option value="">All groups</option>
        {[...new Set([...catalog.values()].map(l=>l.group))].map(g=><option key={g}>{g}</option>)}
      </TaskSelect>
      <TaskSelect aria-label="Sort labels" className="w-auto" value={sort} onChange={e=>setSort(e.target.value)}>
        <option>Name</option><option>Most used</option>
      </TaskSelect>
    </div>
    <div className="grid grid-cols-[1fr_auto] gap-3 border-b px-3 pb-2 text-xs text-muted-foreground md:grid-cols-[2fr_3fr_1fr_5rem]">
      <span>Name</span><span className="hidden md:block">Description</span><span className="hidden md:block">Group</span><span className="text-right">Issues</span>
    </div>
    {!rows.length && <p role="status">No matching labels. Try another name or group.</p>}
    <div>{rows.map(([name,count])=>{
      const entry=catalog.get(name.toLowerCase())
      return <button key={name} onClick={()=>select(name)}
        className="control-focus grid w-full grid-cols-[1fr_auto] items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-muted md:grid-cols-[2fr_3fr_1fr_5rem]">
        <span className="flex items-center gap-3 font-medium wrap-anywhere"><LabelDot name={name} labels={labels}/><span>{name}</span></span>
        <span className="hidden text-muted-foreground wrap-anywhere md:block">{entry?.description||'—'}</span>
        <span className="hidden text-xs text-muted-foreground wrap-anywhere md:block">{entry?.group}</span>
        <span className="text-right tabular-nums">{count} <span className="sr-only">{count===1?'issue':'issues'}</span></span>
      </button>
    })}</div>
  </section>
}
