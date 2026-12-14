import type { WorkItem } from '../../../shared/schemas/project-work'

// Display shorthand only. Links and mutations always use the complete UUID.
export const reference = (id:string) => 'TF-'+id.slice(0,8).toUpperCase()

export function branchName(item:Pick<WorkItem,'id'|'title'>) {
  const slug=item.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,60).replace(/^-|-$/g,'')
  return [reference(item.id).toLowerCase(),slug].filter(Boolean).join('-')
}

export function similarItem(items:WorkItem[],kind:WorkItem['kind'],title:string) {
  const normalize=(value:string)=>value.trim().toLowerCase().replace(/\s+/g,' ')
  return items.find(item=>item.kind===kind && normalize(item.title)===normalize(title))
}

export function workload(rows:WorkItem[]) {
  const remaining=rows.filter(row=>row.status!=='done'&&row.status!=='cancelled')
  return {
    points:remaining.reduce((sum,row)=>sum+(row.points??0),0),
    unestimated:remaining.filter(row=>row.points==null).length,
    unassigned:remaining.filter(row=>!row.assignee).length,
  }
}
