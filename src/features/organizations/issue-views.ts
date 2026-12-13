import { reference } from './issue-tools'
import { z } from 'zod'
import { workKinds, type WorkItem } from '../../../shared/schemas/project-work'
import { taskPriorities, taskStatuses } from '../../../shared/schemas/tasks'

const filters = z.strictObject({
  search:z.string().max(120), kind:z.enum(['',...workKinds]), priority:z.enum(['',...taskPriorities]),
  status:z.enum(['',...taskStatuses]), assignee:z.union([z.enum(['','none','owner']),z.uuid()]),
  sprint:z.union([z.enum(['','none']),z.uuid()]), epic:z.union([z.enum(['','none']),z.uuid()]),
  sort:z.enum(['Title','Priority','Due date','Points']),
})
export type Filters = z.infer<typeof filters>
export const defaults:Filters = {search:'',kind:'',priority:'',status:'',assignee:'',sprint:'',epic:'',sort:'Title'}
export const views = z.array(z.strictObject({name:z.string().trim().min(1).max(40),filters,board:z.boolean()})).max(12)
export function readViews(key:string) {
  try { return views.parse(JSON.parse(localStorage.getItem(key)??'[]')) }
  catch { return [] }
}
export function visibleItems(items:WorkItem[], f:Filters) {
  const needle = f.search.trim().toLowerCase()
  return items.filter(i=>
    (!f.kind || i.kind===f.kind) && (!f.priority || i.priority===f.priority) &&
    (!f.sprint || (i.kind==='ticket' && (i.sprint??'none')===f.sprint)) &&
    (!f.epic || (i.kind==='ticket' && (i.epic??'none')===f.epic)) &&
    (!f.status || i.status===f.status) && (!f.assignee || (i.assignee??'none')===f.assignee) &&
    (!needle || [reference(i.id),i.id,i.title,i.description,...(i.labels??[])].join(' ').toLowerCase().includes(needle))
  ).sort((a,b)=>{
    const order = f.sort==='Priority' ? taskPriorities.indexOf(b.priority)-taskPriorities.indexOf(a.priority)
      : f.sort==='Due date' ? (a.dueDate??'9999-99-99').localeCompare(b.dueDate??'9999-99-99')
      : f.sort==='Points' ? (b.points??-1)-(a.points??-1) : 0
    return order || a.title.localeCompare(b.title)
  })
}

const sharedView = z.strictObject({version:z.literal(1),filters,board:z.boolean(),grouped:z.boolean()})
export type SharedView = z.infer<typeof sharedView>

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
