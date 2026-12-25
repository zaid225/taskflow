import { swimlanes } from '../../../shared/schemas/project-view'
import { laneOptions,laneChange,type LaneOption } from './issue-lanes'
import { TriageActions } from './triage-actions'
import { needsTriage, triageQueue, triageQueues } from './issue-tools'
import { type IssueStatus } from '../../../shared/schemas/issue-workflow'
import { columns, hiddenSchema, type Hidden } from './issue-views'
import { IssueSelection, type Selection } from './issue-selection'
import type { BulkIssues } from '../../../shared/schemas/project-work'
import { focusAdjacentIssue, hierarchy, reference } from './issue-tools'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { DragDropProvider, DragOverlay, useDraggable, useDroppable } from '@dnd-kit/react'
import { LabelDot } from './workspace-directory'
import { usePreference } from './use-inbox'
import { z } from 'zod'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Star,Ellipsis,Bookmark, Link2, GripVertical, SlidersHorizontal, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { PriorityBadge, StatusBadge, TaskDueDate } from '@/features/tasks/components/task-badges'

import { workKinds, type WorkItem } from '../../../shared/schemas/project-work'
import { taskPriorities } from '../../../shared/schemas/tasks'
import { boardGroups, issueTree, defaults, readViews, views, visibleItems, type Filters, viewLink, type SharedView } from './issue-views'

import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
type Props = {
  lanes?:WorkflowSettings['lanes']
  triage?:boolean
  shared?:import('../../../shared/schemas/project-view').ProjectView[]
  publish?:(input:{name:string;layout:SharedView})=>void
  editShared?:(id:string)=>void
  sharedEdit?:{name:string;stale:boolean;save:(input:{name:string;layout:SharedView})=>void}
  removeShared?:(id:string)=>void
  apply:(input:BulkIssues,done:()=>void)=>void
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
  open: (item: WorkItem,full?:boolean)=>void
  move: (item: WorkItem,status:IssueStatus,lane?:string)=>void
  switchView: (board:boolean)=>void
}
type LabelAction = {favorites:string[];favorite:(id:string)=>void;tree:ReturnType<typeof hierarchy>;selection:Selection;hidden:Hidden;filterLabel:(name:string)=>void}
type RowProps = LabelAction & Pick<Props,'lanes'|'triage'|'self'|'project'|'apply'|'advanced'|'catalog'|'colors'|'names'|'board'|'open'|'move'|'busy'|'roster'> & {item:WorkItem;depth?:number}

function issueKeys(event:KeyboardEvent<HTMLButtonElement>,item:WorkItem,toggle:Selection['toggle']){
  if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.nativeEvent.isComposing)return
  const key=event.key.toLowerCase()
  if(key==='x' && item.kind==='ticket' && !event.repeat)toggle(item)
  if(focusAdjacentIssue(event.currentTarget,key))event.preventDefault()
}

function IssueRow({lanes,triage,self,project,apply,favorites,favorite,tree,selection,depth=0,hidden,advanced,filterLabel,catalog,colors,names,item,board,open,move,busy,roster}:RowProps) {
  const progress=tree.stats.get(item.id)
  const [menu,toggleMenu]=useState(false)
  const starred=favorites.includes(item.id)
  const update=(change:BulkIssues['change'])=>apply({items:[{id:item.id,revision:item.revision}],change},()=>{})
  const parent=item.parentId?tree.index.get(item.parentId):undefined
  const blocked=(item.blockers??[]).filter(id=>tree.index.get(id)?.status!=='done')
  const options=laneOptions(advanced,{lanes,names,colors})
  const selected=options.find(o=>o.id===(item.lane??item.status))
  const {ref,handleRef,isDragging} = useDraggable({id:item.id,disabled:busy || !board})
  return <li ref={ref} onContextMenu={e=>{
    if((e.target as HTMLElement).closest('input,select')||window.getSelection()?.toString())return
    e.preventDefault()
    toggleMenu(true)
  }} style={depth?{paddingInlineStart:8+Math.min(depth,4)*14}:undefined} className={'flex flex-wrap items-center gap-2 bg-card px-2 hover:bg-muted/70 '+(board?'rounded-xl border py-3 shadow-sm ':'py-1.5 ')+(isDragging?'opacity-60 ring-2 ring-ring':'')}>
    {item.kind==='ticket' && <input type="checkbox" className="size-4 shrink-0 cursor-pointer accent-primary" aria-label={'Select '+item.title}
      checked={selection.checked.has(item.id)} disabled={busy} onChange={()=>selection.toggle(item)}/>}
    {board && <Button ref={handleRef} size="icon-sm" variant="ghost" className="touch-none cursor-grab" aria-label={'Drag '+item.title} disabled={busy}><GripVertical/></Button>}
    <div className={board?'min-w-32 flex-1 space-y-1':'flex min-w-44 flex-1 flex-wrap items-center gap-2 [&>button]:min-w-36 [&>button]:flex-1'}>
      {item.parentId && <span className="text-xs text-muted-foreground">↳ {reference(item.parentId,parent?.issueNumber,parent?.issueKey)}</span>}
      {!!item.blockers?.length && <span className="text-xs text-muted-foreground">{blocked.length} open prerequisites</span>}
      {!!progress?.total && <span className="rounded-full border px-2 text-xs text-muted-foreground" title="Completed descendants, excluding cancelled issues">{progress.done}/{progress.total} done</span>}
      {!hidden.includes('Reference') && <span className="text-xs font-medium capitalize text-muted-foreground">{item.kind} · <code>{reference(item.id,item.issueNumber,item.issueKey)}</code></span>}
      <button data-issue-title type="button" onKeyDown={e=>{
        if(e.shiftKey&&e.key==='F10'){e.preventDefault();toggleMenu(true)}
        else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();open(item,true)}
        else issueKeys(e,item,selection.toggle)
      }} className="control-focus block w-full rounded text-left text-sm font-medium wrap-anywhere hover:text-primary" onClick={()=>open(item)}>{item.title}</button>
      {!hidden.includes('Labels') && !!item.labels?.length && <div className="flex flex-wrap gap-1">{item.labels.map(l=><Badge asChild key={l} variant="outline" className="rounded-full hover:bg-accent">
        <button type="button" aria-label={'Filter by label '+l} onClick={()=>filterLabel(l)}><LabelDot name={l} labels={catalog}/>{l}</button>
      </Badge>)}</div>}
    </div>
    <div className="flex max-w-full flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {triage && self && <TriageActions item={item} review={triage=>update({triage})} busy={busy}
        take={()=>update({assignee:self})} decline={advanced?()=>update({status:'cancelled'}):undefined}/>}
      {!hidden.includes('Assignee') && (item.kind==='ticket'?<select className="control-focus max-w-28 rounded bg-card py-1" aria-label={'Assignee for '+item.title}
        value={item.assignee??''} disabled={busy} onChange={e=>update({assignee:e.target.value||null})}>
        <option value="">Unassigned</option>{[...roster].map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>:<span>{item.assignee?roster.get(item.assignee):'Unassigned'}</span>)}
      {!hidden.includes('Points') && item.points!=null && <span>{item.points} pts</span>}
      {!hidden.includes('Due date') && item.dueDate && <TaskDueDate date={item.dueDate}/>}
      {!hidden.includes('Priority') && item.priority && <label className="relative rounded focus-within:ring-2 focus-within:ring-ring">
        <PriorityBadge priority={item.priority}/>
        {item.kind==='ticket'&&<select className="absolute inset-0 w-full cursor-pointer opacity-0" aria-label={'Priority for '+item.title}
          value={item.priority} disabled={busy} onChange={e=>update({priority:e.target.value as WorkItem['priority']})}>
          {taskPriorities.map(p=><option key={p}>{p}</option>)}</select>}
      </label>}
      <label className="relative inline-flex rounded-md focus-within:ring-2 focus-within:ring-ring">
        <StatusBadge status={item.status} color={selected?.color} label={selected?.name}/>
        <select className="absolute inset-0 size-full cursor-pointer opacity-0" aria-label={'Status for '+item.title}
          value={item.lane??item.status} disabled={busy} onChange={e=>{
            const change=laneChange(options.find(o=>o.id===e.target.value)!)
            move(item,change.status,change.lane)
          }}>
          {options.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <DropdownMenu open={menu} onOpenChange={toggleMenu}>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={'Actions for '+item.title}>
          {starred?<Star className="fill-primary text-primary"/>:<Ellipsis/>}
        </Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={()=>open(item,true)}>Open full page</DropdownMenuItem>
          <DropdownMenuItem onSelect={()=>favorite(item.id)}>{starred?'Remove favorite':'Add to favorites'}</DropdownMenuItem>
          <DropdownMenuItem onSelect={async()=>{
            const url=new URL(location.href)
            url.search=new URLSearchParams({project,issue:item.id,full:'1'}).toString()
            try{await navigator.clipboard.writeText(url.href);toast.success('Issue link copied')}catch{toast.error('Could not copy link')}
          }}>Copy link</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </li>
}

function Lane({status,items,hasVisibleWork,...props}:Props & LabelAction & {status:LaneOption;hasVisibleWork:boolean}) {
  const {ref,isDropTarget} = useDroppable({id:status.id})
  return <section ref={ref} className={'min-h-36 min-w-0 rounded-xl bg-muted p-3 '+(isDropTarget?'ring-2 ring-ring':'')}>
    <h3 className="mb-3 flex items-center gap-2 text-sm"><StatusBadge status={status.base} color={status.color} label={status.name}/>{items.length}</h3>
    <ul className="space-y-2">{items.map(item=><IssueRow key={item.id} item={item} {...props}/>)}</ul>
    {!items.length && <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">{hasVisibleWork?'Drop work here':'No work in this status'}</p>}
  </section>
}

export function IssueBrowser(props:Props) {
  const tree=hierarchy(props.items)
  const {items,storageKey,roster,board} = props
  const taskStatuses=laneOptions(props.advanced,props)
  const [hidden,hide]=useState<Hidden>(()=>{
    if(props.initial?.hidden)return props.initial.hidden
    try{return hiddenSchema.parse(JSON.parse(localStorage.getItem(storageKey+':columns')??'[]'))}catch{return []}
  })
  function showColumns(next:Hidden) {
    hide(next)
    try{localStorage.setItem(storageKey+':columns',JSON.stringify(next))}catch{toast.error('Display preferences could not be saved.')}
  }
  const [display,setDisplay]=useState(false)
  const [checked,setChecked]=useState(new Map<string,number>())
  const selection:Selection={checked,toggle(item){
    if(props.busy)return
    const next=new Map(checked)
    if(next.has(item.id))next.delete(item.id)
    else if(next.size>=50){toast.error('Select up to 50 tickets.');return}
    else next.set(item.id,item.revision)
    setChecked(next)
  }}
  const [filter,updateFilter] = useState(props.initial?.filters??defaults)
  function setFilter(next:Parameters<typeof updateFilter>[0]){
    setChecked(new Map())
    updateFilter(next)
  }
  function filterLabel(label:string) { setFilter(current=>({...current,label})) }
  const [saved,setSaved] = useState(()=>readViews(storageKey))
  const [expanded,setExpanded] = useState(false)
  const filtersButton=useRef<HTMLButtonElement>(null)
  const [name,setName] = useState('')
  const [sharedName,setSharedName]=useState(props.sharedEdit?.name??'')
  const [favorites,saveFavorites]=usePreference<string[]>(storageKey+':favorites',z.array(z.uuid()).max(200),[])
  const [recent,saveRecent]=usePreference<string[]>(storageKey+':recent',z.array(z.uuid()).max(20),[])
  const [subset,choose]=useState('')
  const actions={favorites,favorite(id:string){
    if(!favorites.includes(id)&&favorites.length>=200)return toast.error('Remove a favorite first (200 maximum).')
    try{saveFavorites(favorites.includes(id)?favorites.filter(v=>v!==id):[id,...favorites])}catch{toast.error('Could not save favorites')}
  },open(item:WorkItem,full=false){
    try{saveRecent([item.id,...recent.filter(v=>v!==item.id)].slice(0,20))}catch{toast.error('Could not save recent issues')}
    props.open(item,full)
  }}
  const [queue,setQueue]=useState<typeof triageQueues[number]>('Incoming')
  const intake=props.triage && items.some(item=>item.triageAccepted!==undefined)
  const pending=props.triage?items.filter(needsTriage):[]
  const queues={Incoming:[] as WorkItem[],Snoozed:[] as WorkItem[],Accepted:[] as WorkItem[]}
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    if(!intake)return
    const clock=window.setInterval(()=>setNow(Date.now()),15000)
    return ()=>window.clearInterval(clock)
  },[intake])
  for(const item of pending)queues[triageQueue(item,now)].push(item)
  const candidates=props.triage?(intake?queues[queue]:pending):items
  const rows = visibleItems(candidates,filter).filter(i=>!subset||(subset==='Favorites'?favorites:recent).includes(i.id))
  if(subset==='Recent')rows.sort((a,b)=>recent.indexOf(a.id)-recent.indexOf(b.id))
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
  const activeFilters = [
    {field:'kind',label:'Type',value:filter.kind},
    {field:'status',label:'Status',value:filter.status && (taskStatuses.find(status=>status.id===filter.status)?.name ?? 'Unavailable status')},
    {field:'priority',label:'Priority',value:filter.priority},
    {field:'assignee',label:'Assignee',value:filter.assignee==='none'?'Unassigned':filter.assignee && (roster.get(filter.assignee)??'Unavailable member')},
    {field:'sprint',label:'Sprint',value:filter.sprint==='none'?'Backlog only':filter.sprint && (tree.index.get(filter.sprint)?.title??'Unavailable sprint')},
    {field:'epic',label:'Epic',value:filter.epic==='none'?'No epic':filter.epic && (tree.index.get(filter.epic)?.title??'Unavailable epic')},
    {field:'sort',label:'Sort',value:filter.sort===defaults.sort?'':filter.sort},
  ] as const
  const visibleFilters = activeFilters.filter(option=>option.value)
  const [swimlane,setSwimlane]=useState(props.initial?.swimlane)
  const [grouped,setGrouped]=useState(props.initial?.grouped??true)
  async function copyView() {
    if(filter.search && !window.confirm('This link includes your search text. Copy it for project members?')) return
    try {
      await navigator.clipboard.writeText(viewLink(location.href,props.project,{version:1,filters:filter,board,grouped,hidden,swimlane}))
      toast.success('View link copied. Project access is still required.')
    } catch {toast.error('Could not copy this view. Check clipboard access.')}
  }
  const completed = tickets.filter(t=>t.status==='done')
  const points = (list:WorkItem[])=>list.reduce((sum,t)=>sum+(t.points??0),0)
  return <section data-issues className="space-y-3" onKeyDown={e=>{
    if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')){
      e.preventDefault()
      e.currentTarget.querySelector<HTMLInputElement>('input[type=search]')?.focus()
    }
  }}>
    <div className="flex flex-wrap items-center gap-2">
      <Input type="search" maxLength={120} aria-label="Search project work" className="min-w-40 flex-1" placeholder="Search issues…" value={filter.search} onChange={e=>setFilter({...filter,search:e.target.value})}/>
      {filter.label && <Button size="sm" variant="secondary" onClick={()=>filterLabel('')} aria-label={'Clear label '+filter.label}>
        <LabelDot name={filter.label} labels={props.catalog}/>{filter.label}<X/>
      </Button>}
      {intake && triageQueues.map(label=><Button key={label} size="sm" variant={queue===label?'secondary':'outline'}
        aria-pressed={queue===label} disabled={props.busy} onClick={()=>{setChecked(new Map());setQueue(label)}}>{label} <span className="tabular-nums text-muted-foreground">{queues[label].length}</span></Button>)}
      {['Favorites','Recent'].map(label=><Button key={label} size="sm" variant={subset===label?'secondary':'ghost'} aria-pressed={subset===label}
        onClick={()=>{setChecked(new Map());choose(subset===label?'':label)}}>{label}</Button>)}
      {board && <label className="flex items-center gap-2 text-xs">Swimlanes
        <TaskSelect value={swimlane??''} onChange={e=>setSwimlane(swimlanes.find(v=>v===e.target.value))}>
          <option value="">None</option>
          {swimlanes.map(value=><option key={value}>{value}</option>)}
        </TaskSelect>
      </label>}
      {!board && <Button size="sm" variant={grouped?'secondary':'ghost'} aria-pressed={grouped} onClick={()=>setGrouped(!grouped)}>Group by status</Button>}
      {!props.triage && props.self && <Button size="sm" variant={filter.assignee===props.self?'secondary':'ghost'}
        aria-pressed={filter.assignee===props.self} onClick={()=>setFilter({...filter,assignee:filter.assignee===props.self?'':props.self??''})}>Assigned to me</Button>}
      <Button size="sm" variant="ghost" aria-expanded={display} onClick={()=>setDisplay(!display)}>Display</Button>
      <Button ref={filtersButton} size="sm" variant="outline" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><SlidersHorizontal/>Filters</Button>
      <Button type="button" size="sm" variant="ghost" onClick={copyView}><Link2/>Copy view link</Button>
      {(subset||Object.keys(defaults).some(k=>filter[k as keyof Filters]!==defaults[k as keyof Filters])) &&
        <Button size="sm" variant="ghost" onClick={()=>{choose('');setFilter(defaults)}}>Clear filters</Button>}
    </div>
    {!!visibleFilters.length && <ul aria-label="Active issue filters" className="flex flex-wrap gap-2">
      {visibleFilters.map(({field,label,value})=><li key={field} className="min-w-0">
        <Button type="button" size="sm" variant="secondary" className="h-auto min-h-7 max-w-full whitespace-normal"
          aria-label={'Clear '+label.toLowerCase()+' filter: '+value} onClick={()=>{
            setFilter({...filter,[field]:defaults[field]})
            filtersButton.current?.focus()
          }}>
          <span className="min-w-0 break-words text-left">{label} · {value}</span><X aria-hidden="true"/>
        </Button>
      </li>)}
    </ul>}
    {display && <fieldset className="flex flex-wrap gap-4 rounded-lg border p-3 text-sm">
      <legend className="px-1 text-xs text-muted-foreground">Visible properties on this device</legend>
      {columns.map(col=><label key={col} className="flex items-center gap-2">
        <input type="checkbox" checked={!hidden.includes(col)} onChange={()=>{
          const next=hidden.includes(col)?hidden.filter(c=>c!==col):[...hidden,col]
          showColumns(next)
        }}/>{col}
      </label>)}
    </fieldset>}
    {expanded && <section className="rounded-xl border bg-card p-3 text-sm">
      <div className="my-3 grid grid-cols-2 gap-2 lg:grid-cols-5">
        {select('kind','All types',workKinds)}
        {select('status','All statuses',taskStatuses.map(s=>s.id),Object.fromEntries(taskStatuses.map(s=>[s.id,s.name])))}
        {select('label','All labels',[...new Set([filter.label,...items.flatMap(i=>i.labels??[])].filter(Boolean))].sort())}
        {select('priority','All priorities',taskPriorities)}
        {select('assignee','All assignees',['none',...roster.keys()],{none:'Unassigned',...Object.fromEntries(roster)})}
        {parentFilter('sprint')}
        {parentFilter('epic')}
        {select('sort','Sort by',['Title','Priority','Due date','Points'])}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={e=>{
        e.preventDefault()
        if (name.trim() && saved.length<12 && !saved.some(v=>v.name===name.trim())) persist([...saved,{name:name.trim(),filters:filter,board,hidden,grouped,swimlane}])
      }}>
        <Input className="min-w-40 flex-1" aria-label="View name" placeholder="Name this view on this device" value={name} maxLength={40} onChange={e=>setName(e.target.value)}/>
        <Button variant="outline" disabled={!name.trim() || saved.length>=12 || saved.some(v=>v.name===name.trim())}><Bookmark/>Save view ({saved.length}/12)</Button>
        {props.publish && <Button type="button" disabled={props.busy||!name.trim()||(props.shared?.length??0)>=12}
          onClick={()=>{
            if(window.confirm('Share this layout and its filters, including any search text, with every project editor?'))
              props.publish?.({name,layout:{version:1,filters:filter,board,grouped,hidden,swimlane}})
          }}>Share with project</Button>}
      </form>
    </section>}
    {props.sharedEdit&&<form className="flex flex-wrap items-end gap-2 rounded-md border p-3" onSubmit={event=>{
      event.preventDefault()
      if(!props.sharedEdit||props.busy||props.sharedEdit.stale||!sharedName.trim())return
      if(window.confirm('Replace the shared name, layout and filters for everyone who can access this project?'))
        props.sharedEdit.save({name:sharedName.trim(),layout:{version:1,filters:filter,board,grouped,hidden,swimlane}})
    }}>
      <label className="grid min-w-40 flex-1 gap-1 text-sm">Shared view name
        <Input value={sharedName} maxLength={40} onChange={event=>setSharedName(event.target.value)}/>
      </label>
      <Button disabled={!sharedName.trim()||props.busy||props.sharedEdit.stale}>Update shared view</Button>
      {props.sharedEdit.stale&&<p role="alert" className="w-full text-sm">Someone updated this view. Copy your filters if needed, then exit and reopen the view to load the latest version.</p>}
    </form>}
    {!!props.shared?.length && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">Project views
      {props.shared.map(({id,name,layout})=><div className="flex rounded-lg border" key={id}>
        <Button size="sm" variant="ghost" onClick={()=>{
          setFilter(layout.filters)
          setSwimlane(layout.swimlane)
          setGrouped(layout.grouped)
          hide(layout.hidden??[])
          props.switchView(layout.board)
        }}>{name}</Button>
        {props.editShared&&<Button type="button" size="sm" variant="ghost" aria-label={'Edit shared view '+name}
          disabled={props.busy} onClick={()=>props.editShared?.(id)}>Edit</Button>}
        {props.removeShared && <Button size="icon-sm" variant="ghost" disabled={props.busy} aria-label={'Remove shared view '+name}
          onClick={()=>{if(window.confirm('Remove this view for everyone in this project?'))props.removeShared?.(id)}}><X/></Button>}
      </div>)}
    </div>}
    {!!saved.length && <div className="flex flex-wrap gap-2">{saved.map(v=><div className="flex rounded-lg border" key={v.name}>
      <Button size="sm" variant="ghost" onClick={()=>{setFilter(v.filters);setSwimlane(v.swimlane);setGrouped(v.grouped??true);if(v.hidden)showColumns(v.hidden);props.switchView(v.board)}}>{v.name}</Button>
      <Button size="icon-sm" variant="ghost" aria-label={'Remove view '+v.name} onClick={()=>persist(saved.filter(s=>s!==v))}><X/></Button>
    </div>)}</div>}
    {!rows.length && !!items.length && <p className="p-4 text-sm">{props.triage&&!candidates.length?'No issues in this queue.':'No matches. Try clearing the filters.'}</p>}
    <IssueSelection busy={props.busy} rows={rows} checked={checked} select={setChecked} statuses={taskStatuses}
      roster={roster} apply={props.apply}/>
    {board ? boardGroups(rows,items,roster,rows.length?swimlane:undefined).map(group=>
      <section key={group.id} className="space-y-2">
        {group.name&&<h3 className="flex items-center gap-2 border-b py-2 text-sm font-medium wrap-anywhere">
          {group.name}<Badge variant="secondary">{group.rows.length}</Badge>
        </h3>}
        <DragDropProvider onDragEnd={event=>{
          const {source,target}=event.operation
          const item=group.rows.find(row=>row.id===source?.id)
          const status=taskStatuses.find(s=>s.id===target?.id)
          if(!event.canceled&&!props.busy&&item&&status&&(item.lane??item.status)!==status.id)
            props.move(item,status.base,laneChange(status).lane)
        }}>
          <div className="flex snap-x gap-3 overflow-x-auto p-1 pb-3">
            {taskStatuses.map(status=><div key={status.id} className="min-w-[min(17rem,90%)] flex-1 snap-start">
              <Lane tree={tree} selection={selection} hidden={hidden} {...props} {...actions} filterLabel={filterLabel}
                status={status} hasVisibleWork={group.rows.length>0} items={group.rows.filter(i=>(i.lane??i.status)===status.id)}/>
            </div>)}
          </div>
          <DragOverlay dropAnimation={null}>
            {source=>{
              const item=tree.index.get(String(source.id))
              return item && <div aria-hidden className="w-60 max-w-full rounded-lg border bg-card p-3 text-sm shadow-md">
                <p className="text-xs text-muted-foreground">{reference(item.id,item.issueNumber,item.issueKey)}</p>
                <p className="font-medium wrap-anywhere">{item.title}</p>
              </div>
            }}
          </DragOverlay>
        </DragDropProvider>
      </section>
    ) : <DragDropProvider>{grouped ? taskStatuses.map(status=>{
        const group=rows.filter(item=>(item.lane??item.status)===status.id)
        if(!group.length) return null
        return <details open key={status.id} className="mb-2">
          <summary className="control-focus cursor-pointer rounded-lg bg-muted px-3 py-2 text-sm font-medium">
            <StatusBadge status={status.base} color={status.color} label={status.name}/> <span className="ml-1 text-xs text-muted-foreground">{group.length}</span>
          </summary>
          <ul className="divide-y divide-border/60">{group.map(item=><IssueRow tree={tree} selection={selection} hidden={hidden} filterLabel={filterLabel} key={item.id} item={item} {...props} {...actions}/>)}</ul>
        </details>
      }) : <ul className="divide-y overflow-hidden rounded-xl border">{issueTree(rows).map(({item,depth})=><IssueRow depth={depth} tree={tree} selection={selection} hidden={hidden} filterLabel={filterLabel} key={item.id} item={item} {...props} {...actions}/>)}</ul>}
    </DragDropProvider>}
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
