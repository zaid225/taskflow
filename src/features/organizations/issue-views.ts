import { reference } from './issue-tools'
import { z } from 'zod'
import {taskPriorities} from '../../../shared/schemas/tasks'
import type {WorkItem} from '../../../shared/schemas/project-work'
import {sharedView,type SharedView,type Filters} from '../../../shared/schemas/project-view'
export {columns,hiddenSchema,type Hidden,type Filters,type SharedView} from '../../../shared/schemas/project-view'
export const defaults:Filters = {label:'',search:'',kind:'',priority:'',status:'',assignee:'',sprint:'',epic:'',sort:'Title'}
export const views = z.array(z.strictObject({name:z.string().trim().min(1).max(40),filters:sharedView.shape.filters,swimlane:sharedView.shape.swimlane,board:z.boolean(),grouped:z.boolean().optional(),hidden:sharedView.shape.hidden})).max(12)
export function readViews(key:string) {
  try { return views.parse(JSON.parse(localStorage.getItem(key)??'[]')) }
  catch { return [] }
}
export function visibleItems(items:WorkItem[], f:Filters) {
  const needle = f.search.trim().toLowerCase()
  return items.filter(i=>
    (!f.label || i.labels?.some(l=>l.toLowerCase()===f.label.toLowerCase())) &&
    (!f.kind || i.kind===f.kind) && (!f.priority || i.priority===f.priority) &&
    (!f.sprint || (i.kind==='ticket' && (i.sprint??'none')===f.sprint)) &&
    (!f.epic || (i.kind==='ticket' && (i.epic??'none')===f.epic)) &&
    (!f.status || (i.lane??i.status)===f.status) && (!f.assignee || (i.assignee??'none')===f.assignee) &&
    (!needle || [reference(i.id,i.issueNumber,i.issueKey),reference(i.id,i.issueNumber),reference(i.id),i.id,i.title,i.description,...(i.labels??[])].join(' ').toLowerCase().includes(needle))
  ).sort((a,b)=>{
    const order = f.sort==='Priority' ? taskPriorities.indexOf(b.priority)-taskPriorities.indexOf(a.priority)
      : f.sort==='Due date' ? (a.dueDate??'9999-99-99').localeCompare(b.dueDate??'9999-99-99')
      : f.sort==='Points' ? (b.points??-1)-(a.points??-1) : 0
    return order || a.title.localeCompare(b.title)
  })
}

export function decodeView(value:string|null):SharedView|null {
  if(!value || value.length>1500) return null
  try {return sharedView.parse(JSON.parse(value))}
  catch {return null}
}

export function viewLink(current:string,project:string,view:SharedView) {
  const link=new URL(current)
  link.search=''
  link.hash=''
  link.searchParams.set('project',z.uuid().parse(project))
  link.searchParams.set('layout',JSON.stringify(sharedView.parse(view)))
  return link.href
}

// Keep sorted siblings together. Filtering out a parent promotes its visible children.
export function issueTree<T extends Pick<WorkItem,'id'|'parentId'>>(rows:T[]) {
  const children=new Map(rows.map(item=>[item.id,[] as T[]]))
  const roots:T[]=[]
  for(const item of rows) (children.get(item.parentId??'')??roots).push(item)
  const result:{item:T;depth:number}[]=[]
  const stack=roots.reverse().map(item=>({item,depth:0}))
  while(stack.length){
    const row=stack.pop()!
    result.push(row)
    for(const item of children.get(row.item.id)!.reverse())stack.push({item,depth:row.depth+1})
  }
  return result.length===rows.length?result:rows.map(item=>({item,depth:0}))
}


export function boardGroups(rows:WorkItem[],items:WorkItem[],roster:Map<string,string>,by:SharedView['swimlane']) {
  if(!by)return [{id:'all',name:'',rows}]
  const lookup=new Map(items.map(item=>[item.id,item.title]))
  const groups=new Map<string,WorkItem[]>()
  for(const row of rows){
    const key=by==='Priority'?row.priority:by==='Type'?row.kind:by==='Assignee'?row.assignee:
      by==='Sprint'?row.sprint:row.epic
    const id=key??'none'
    if(!groups.has(id))groups.set(id,[])
    groups.get(id)!.push(row)
  }
  return Array.from(groups,([id,rows])=>{
    const name=id==='none'?(by==='Assignee'?'Unassigned':'No '+by.toLowerCase()):
      by==='Assignee'?roster.get(id)??'Former member':
      by==='Sprint'||by==='Epic'?lookup.get(id)??'Unavailable':id[0].toUpperCase()+id.slice(1)
    return {id,name,rows}
  }).sort((a,b)=>{
    if(by==='Priority')return ['high','medium','low'].indexOf(a.id)-['high','medium','low'].indexOf(b.id)
    return Number(a.id==='none')-Number(b.id==='none')||a.name.localeCompare(b.name)
  })
}

export const workspaceIssueDisplay = z.strictObject({
  grouping: z.enum(['Status','Priority','Project','Due date','None']),
  density: z.enum(['compact','comfortable']),
  showLabels: z.boolean(),
})
export type WorkspaceIssueDisplay = z.infer<typeof workspaceIssueDisplay>
