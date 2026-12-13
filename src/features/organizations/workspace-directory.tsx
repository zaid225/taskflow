import { Box } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import type { WorkspaceIssue } from '../../../shared/schemas/project-work'
import { useProjects } from './use-workspaces'

export function LabelDot({name}:{name:string}) {
  const colors=['bg-indigo-500','bg-orange-500','bg-emerald-500','bg-pink-500','bg-sky-500','bg-purple-500']
  const index=Array.from(name).reduce((n,c)=>n+c.charCodeAt(0),0)%colors.length
  return <span aria-hidden className={'size-2 shrink-0 rounded-full '+colors[index]}/>
}

type Props={org:string;items:WorkspaceIssue[];search:string}
export function ProjectDirectory({org,items,search}:Props) {
  const projects=useProjects(org)
  if(projects.isPending) return <p role="status">Loading projects…</p>
  if(projects.isError) return <Button onClick={()=>void projects.refetch()}>Retry projects</Button>
  const totals=new Map<string,{total:number;done:number}>()
  for(const item of items) {
    if(item.kind!=='ticket') continue
    const count=totals.get(item.projectId)??{total:0,done:0}
    count.total++
    if(item.status==='done') count.done++
    totals.set(item.projectId,count)
  }
  const rows=projects.data.filter(p=>p.name.toLowerCase().includes(search.toLowerCase()))
  if(!rows.length) return <p>No matching projects.</p>
  return <div className="divide-y text-sm">
    <div className="hidden grid-cols-[1fr_7rem_10rem_8rem] gap-4 px-3 py-2 text-xs text-muted-foreground lg:grid">
      <span>Project</span><span>Issues</span><span>Completion</span><span>Status</span>
    </div>
    {rows.map(p=>{
      const {total,done}=totals.get(p.id)??{total:0,done:0}
      return <Link key={p.id} to={'/organizations/'+org+'?project='+p.id}
        className="control-focus grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg px-3 py-4 hover:bg-muted lg:grid-cols-[1fr_7rem_10rem_8rem] lg:gap-4">
        <span className="flex items-center gap-3 font-medium wrap-anywhere"><Box className="size-4 shrink-0 text-primary"/>{p.name}</span>
        <span className="tabular-nums">{total} <span className="lg:sr-only">issues</span></span>
        <span className="flex items-center gap-2 text-xs tabular-nums">
          {total ? <><progress aria-label={p.name+' completion'} className="h-2 w-20 accent-primary" value={done} max={total}/>{Math.round(done/total*100)}%</> : 'No issues'}
        </span>
        <StatusBadge status={p.status}/>
      </Link>
    })}
  </div>
}

export function LabelDirectory({items,search,select}:Omit<Props,'org'>&{select:(name:string)=>void}) {
  const counts=new Map<string,number>()
  for(const item of items) {
    if(item.kind==='ticket') for(const label of new Set(item.labels)) counts.set(label,(counts.get(label)??0)+1)
  }
  const rows=[...counts].filter(([name])=>name.toLowerCase().includes(search.toLowerCase())).sort(([a],[b])=>a.localeCompare(b))
  if(!rows.length) return <p>No labels found. Add labels when editing an issue.</p>
  return <div className="divide-y text-sm">
    {rows.map(([name,count])=><button key={name} onClick={()=>select(name)}
      className="control-focus flex w-full items-center gap-3 rounded-md p-3 hover:bg-muted">
      <LabelDot name={name}/>{name}<span className="ml-auto text-muted-foreground">{count} {count===1?'issue':'issues'}</span>
    </button>)}
  </div>
}
