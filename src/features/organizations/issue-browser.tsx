import { issueStatuses, issueNames, type IssueStatus } from '../../../shared/schemas/issue-workflow'
import { z } from 'zod'
const columns=['Reference','Labels','Assignee','Points','Due date','Priority'] as const
const hiddenSchema=z.array(z.enum(columns)).max(columns.length)
type Hidden=z.infer<typeof hiddenSchema>
import { reference } from './issue-tools'
import { useState } from 'react'
import { DragDropProvider, useDraggable, useDroppable } from '@dnd-kit/react'
import { LabelDot } from './workspace-directory'
import { Bookmark, Link2, GripVertical, SlidersHorizontal, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { PriorityBadge, StatusBadge, TaskDueDate } from '@/features/tasks/components/task-badges'

import { workKinds, type WorkItem } from '../../../shared/schemas/project-work'
import { taskPriorities, taskStatuses as basicStatuses } from '../../../shared/schemas/tasks'
import { issueTree, defaults, readViews, views, visibleItems, type Filters, viewLink, type SharedView } from './issue-views'

import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
type Props = {
  advanced?: boolean
  catalog?:WorkflowSettings['labels']
  colors?:Partial<Record<IssueStatus,NonNullable<WorkflowSettings['colors']>['todo']>>
  project:string
  initial:SharedView|null
  names?:Partial<Record<IssueStatus,string>>
  items: WorkItem[]
  board: boolean
  busy: boolean
  storageKey: string
  self: string | undefined
  roster: Map<string,string>
  open: (item: WorkItem)=>void
  move: (item: WorkItem,status:IssueStatus)=>void
  switchView: (board:boolean)=>void
}
type LabelAction = {hidden:Hidden;filterLabel:(name:string)=>void}
type RowProps = LabelAction & Pick<Props,'advanced'|'catalog'|'colors'|'names'|'board'|'open'|'move'|'busy'|'roster'> & {item:WorkItem;depth?:number}

function IssueRow({depth=0,hidden,advanced,filterLabel,catalog,colors,names,item,board,open,move,busy,roster}:RowProps) {
  const taskStatuses=advanced?issueStatuses:basicStatuses
  const {ref,handleRef,isDragging} = useDraggable({id:item.id,disabled:busy || !board})
  return <li ref={ref} style={depth?{paddingInlineStart:8+Math.min(depth,4)*14}:undefined} className={'flex flex-wrap items-center gap-2 bg-card px-2 hover:bg-muted/70 '+(board?'rounded-xl border py-3 shadow-sm ':'py-1.5 ')+(isDragging?'opacity-60 ring-2 ring-ring':'')}>
    {board && <Button ref={handleRef} size="icon-sm" variant="ghost" className="touch-none cursor-grab" aria-label={'Drag '+item.title}><GripVertical/></Button>}
    <div className={board?'min-w-32 flex-1 space-y-1':'flex min-w-44 flex-1 flex-wrap items-center gap-2 [&>button]:min-w-36 [&>button]:flex-1'}>
      {item.parentId && <span className="text-xs text-muted-foreground">↳ {reference(item.parentId)}</span>}
      {!!item.blockers?.length && <span className="text-xs text-muted-foreground">{item.blockers.length} prerequisites</span>}
      {!hidden.includes('Reference') && <span className="text-xs font-medium capitalize text-muted-foreground">{item.kind} · <code>{reference(item.id)}</code></span>}
      <button type="button" className="control-focus block w-full rounded text-left text-sm font-medium wrap-anywhere hover:text-primary" onClick={()=>open(item)}>{item.title}</button>
      {!hidden.includes('Labels') && !!item.labels?.length && <div className="flex flex-wrap gap-1">{item.labels.map(l=><Badge asChild key={l} variant="outline" className="rounded-full hover:bg-accent">
        <button type="button" aria-label={'Filter by label '+l} onClick={()=>filterLabel(l)}><LabelDot name={l} labels={catalog}/>{l}</button>
      </Badge>)}</div>}
    </div>
    <div className="flex max-w-full flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {!hidden.includes('Assignee') && <span className="max-w-32 truncate">{item.assignee ? roster.get(item.assignee) : 'Unassigned'}</span>}
      {!hidden.includes('Points') && item.points!=null && <span>{item.points} pts</span>}
      {!hidden.includes('Due date') && item.dueDate && <TaskDueDate date={item.dueDate}/>}
      {!hidden.includes('Priority') && item.priority && <PriorityBadge priority={item.priority}/>}
      <label className="relative inline-flex rounded-md focus-within:ring-2 focus-within:ring-ring">
        <StatusBadge status={item.status} color={colors?.[item.status]} label={names?.[item.status]}/>
        <select className="absolute inset-0 size-full cursor-pointer opacity-0" aria-label={'Status for '+item.title}
          value={item.status} onChange={e=>move(item,e.target.value as IssueStatus)}>
          {taskStatuses.map(s=><option key={s} value={s}>{names?.[s]??issueNames[s]}</option>)}
        </select>
      </label>
    </div>
  </li>
}

function Lane({status,items,...props}:Props & LabelAction & {status:IssueStatus}) {
  const {ref,isDropTarget} = useDroppable({id:status})
  return <section ref={ref} className={'min-h-36 min-w-0 rounded-xl bg-muted p-3 '+(isDropTarget?'ring-2 ring-ring':'')}>
    <h3 className="mb-3 flex items-center gap-2 text-sm"><StatusBadge status={status} color={props.colors?.[status]} label={props.names?.[status]}/>{items.length}</h3>
    <ul className="space-y-2">{items.map(item=><IssueRow key={item.id} item={item} {...props}/>)}</ul>
    {!items.length && <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">Drop work here</p>}
  </section>
}

export function IssueBrowser(props:Props) {
  const {items,storageKey,roster,board} = props
  const taskStatuses=props.advanced?issueStatuses:basicStatuses
  const [hidden,hide]=useState<Hidden>(()=>{
    try{return hiddenSchema.parse(JSON.parse(localStorage.getItem(storageKey+':columns')??'[]'))}catch{return []}
  })
  const [display,setDisplay]=useState(false)
  const [filter,setFilter] = useState(props.initial?.filters??defaults)
  function filterLabel(label:string) { setFilter(current=>({...current,label})) }
  const [saved,setSaved] = useState(()=>readViews(storageKey))
  const [expanded,setExpanded] = useState(false)
  const [name,setName] = useState('')
  const rows = visibleItems(items,filter)
  function persist(next:typeof saved) {
    try {
      localStorage.setItem(storageKey,JSON.stringify(views.parse(next)))
      setSaved(next)
      setName('')
    } catch { toast.error('Unable to save views on this device.') }
  }
  function select(field:keyof Filters,label:string,options:readonly string[],names:Record<string,string>={}) {
    return <TaskSelect aria-label={label} value={filter[field]} onChange={e=>setFilter({...filter,[field]:e.target.value})}>
      {field!=='sort' && <option value="">{label}</option>}
      {options.map(k=><option key={k} value={k}>{Object.hasOwn(names,k)?names[k]:k}</option>)}
    </TaskSelect>
  }
  function parentFilter(field:'sprint'|'epic') {
    const parents = items.filter(item=>item.kind===field)
    return select(field,field==='sprint'?'All sprints':'All epics',['none',...parents.map(p=>p.id)],{
      none:field==='sprint'?'Backlog only':'No epic', ...Object.fromEntries(parents.map(p=>[p.id,p.title])),
    })
  }
  const tickets = rows.filter(row=>row.kind==='ticket'&&row.status!=='cancelled')
  const [grouped,setGrouped]=useState(props.initial?.grouped??true)
  async function copyView() {
    if(filter.search && !window.confirm('This link includes your search text. Copy it for project members?')) return
    try {
      await navigator.clipboard.writeText(viewLink(location.href,props.project,{version:1,filters:filter,board,grouped}))
      toast.success('View link copied. Project access is still required.')
    } catch {toast.error('Could not copy this view. Check clipboard access.')}
  }
  const completed = tickets.filter(t=>t.status==='done')
  const points = (list:WorkItem[])=>list.reduce((sum,t)=>sum+(t.points??0),0)
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <Input type="search" maxLength={120} aria-label="Search project work" className="min-w-40 flex-1" placeholder="Search issues…" value={filter.search} onChange={e=>setFilter({...filter,search:e.target.value})}/>
      {filter.label && <Button size="sm" variant="secondary" onClick={()=>filterLabel('')} aria-label={'Clear label '+filter.label}>
        <LabelDot name={filter.label} labels={props.catalog}/>{filter.label}<X/>
      </Button>}
      {!board && <Button size="sm" variant={grouped?'secondary':'ghost'} aria-pressed={grouped} onClick={()=>setGrouped(!grouped)}>Group by status</Button>}
      {props.self && <Button size="sm" variant={filter.assignee===props.self?'secondary':'ghost'}
        aria-pressed={filter.assignee===props.self} onClick={()=>setFilter({...filter,assignee:filter.assignee===props.self?'':props.self??''})}>Assigned to me</Button>}
      <Button size="sm" variant="ghost" aria-expanded={display} onClick={()=>setDisplay(!display)}>Display</Button>
      <Button size="sm" variant="outline" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><SlidersHorizontal/>Filters</Button>
      <Button type="button" size="sm" variant="ghost" onClick={copyView}><Link2/>Copy view link</Button>
      {Object.keys(defaults).some(k=>filter[k as keyof Filters]!==defaults[k as keyof Filters]) &&
        <Button size="sm" variant="ghost" onClick={()=>setFilter(defaults)}>Clear filters</Button>}
    </div>
    {display && <fieldset className="flex flex-wrap gap-4 rounded-lg border p-3 text-sm">
      <legend className="px-1 text-xs text-muted-foreground">Visible properties on this device</legend>
      {columns.map(col=><label key={col} className="flex items-center gap-2">
        <input type="checkbox" checked={!hidden.includes(col)} onChange={()=>{
          const next=hidden.includes(col)?hidden.filter(c=>c!==col):[...hidden,col]
          hide(next)
          try{localStorage.setItem(storageKey+':columns',JSON.stringify(next))}catch{toast.error('Display preferences could not be saved.')}
        }}/>{col}
      </label>)}
    </fieldset>}
    {expanded && <section className="rounded-xl border bg-card p-3 text-sm">
      <div className="my-3 grid grid-cols-2 gap-2 lg:grid-cols-5">
        {select('kind','All types',workKinds)}
        {select('status','All statuses',taskStatuses,{...issueNames,...props.names})}
        {select('label','All labels',[...new Set([filter.label,...items.flatMap(i=>i.labels??[])].filter(Boolean))].sort())}
        {select('priority','All priorities',taskPriorities)}
        {select('assignee','All assignees',['none',...roster.keys()],{none:'Unassigned',...Object.fromEntries(roster)})}
        {parentFilter('sprint')}
        {parentFilter('epic')}
        {select('sort','Sort by',['Title','Priority','Due date','Points'])}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={e=>{
        e.preventDefault()
        if (name.trim() && saved.length<12 && !saved.some(v=>v.name===name.trim())) persist([...saved,{name:name.trim(),filters:filter,board}])
      }}>
        <Input className="min-w-40 flex-1" aria-label="View name" placeholder="Name this view on this device" value={name} maxLength={40} onChange={e=>setName(e.target.value)}/>
        <Button variant="outline" disabled={!name.trim() || saved.length>=12 || saved.some(v=>v.name===name.trim())}><Bookmark/>Save view ({saved.length}/12)</Button>
      </form>
    </section>}
    {!!saved.length && <div className="flex flex-wrap gap-2">{saved.map(v=><div className="flex rounded-lg border" key={v.name}>
      <Button size="sm" variant="ghost" onClick={()=>{setFilter(v.filters);props.switchView(v.board)}}>{v.name}</Button>
      <Button size="icon-sm" variant="ghost" aria-label={'Remove view '+v.name} onClick={()=>persist(saved.filter(s=>s!==v))}><X/></Button>
    </div>)}</div>}
    {!rows.length && !!items.length && <p className="p-4 text-sm">No matches. Try clearing the filters.</p>}
    <DragDropProvider onDragEnd={event=>{
      const {source,target} = event.operation
      const item = rows.find(row=>row.id===source?.id)
      const status = taskStatuses.find(s=>s===target?.id)
      if (!event.canceled && !props.busy && item && status && item.status!==status) props.move(item,status)
    }}>
      {board ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{taskStatuses.map(status=>
        <Lane hidden={hidden} {...props} filterLabel={filterLabel} key={status} status={status} items={rows.filter(i=>i.status===status)}/>
      )}</div> : grouped ? taskStatuses.map(status=>{
        const group=rows.filter(item=>item.status===status)
        if(!group.length) return null
        return <details open key={status} className="mb-2">
          <summary className="control-focus cursor-pointer rounded-lg bg-muted px-3 py-2 text-sm font-medium">
            <StatusBadge status={status} color={props.colors?.[status]} label={props.names?.[status]}/> <span className="ml-1 text-xs text-muted-foreground">{group.length}</span>
          </summary>
          <ul className="divide-y divide-border/60">{group.map(item=><IssueRow hidden={hidden} filterLabel={filterLabel} key={item.id} item={item} {...props}/>)}</ul>
        </details>
      }) : <ul className="divide-y overflow-hidden rounded-xl border">{issueTree(rows).map(({item,depth})=><IssueRow depth={depth} hidden={hidden} filterLabel={filterLabel} key={item.id} item={item} {...props}/>)}</ul>}
    </DragDropProvider>
    <footer className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      <span role="status">{rows.length} of {items.length} items</span>
      {!!tickets.length && <>
        <progress aria-label="Visible ticket progress" className="ml-auto h-2 w-20 accent-primary" value={completed.length} max={tickets.length}/>
        <span>{completed.length} / {tickets.length} tickets done</span>
        {points(tickets)>0 && <span>{points(completed)} / {points(tickets)} points</span>}
      </>}
    </footer>
  </section>
}
