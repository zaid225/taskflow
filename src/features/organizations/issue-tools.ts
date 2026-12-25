import type { WorkItem } from '../../../shared/schemas/project-work'

export function issueHref(org:string,project:string,issue:string,full=false) {
  return '/organizations/'+org+'?'+new URLSearchParams({project,issue,...(full?{full:'1'}:{})})
}

export function focusAdjacentIssue(current:HTMLElement,key:string) {
  if(key!=='j'&&key!=='k')return false
  const root=current.closest('[data-issues]')
  if(!root)return false
  const titles=Array.from(root.querySelectorAll<HTMLElement>('[data-issue-title]'))
    .filter(row=>!row.closest('details:not([open])'))
  titles[titles.indexOf(current)+(key==='j'?1:-1)]?.focus()
  return true
}

// Display shorthand only. Links and mutations always use the complete UUID.
export const reference = (id:string,number?:number|null,key?:string|null) => key??'TF-'+(number??id.slice(0,8).toUpperCase())

export function branchName(item:Pick<WorkItem,'id'|'title'|'issueKey'|'issueNumber'>) {
  const slug=item.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,60).replace(/^-|-$/g,'')
  return [reference(item.id,item.issueNumber,item.issueKey).toLowerCase(),slug].filter(Boolean).join('-')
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

export { hierarchy } from '../../../shared/schemas/issue-workflow'

export const triageQueues=['Incoming','Snoozed','Accepted'] as const
export function triageQueue(item:Pick<WorkItem,'triageAccepted'|'snoozedUntil'>, now=Date.now()){
  if(item.triageAccepted)return 'Accepted'
  return item.snoozedUntil && Date.parse(item.snoozedUntil)>now?'Snoozed':'Incoming'
}

export function needsTriage(item:Pick<WorkItem,'kind'|'assignee'|'status'>){
  return item.kind==='ticket' && item.assignee===null && item.status!=='done' && item.status!=='cancelled'
}

export function planningPeriod(item:Pick<WorkItem,'startDate'|'dueDate'|'status'>,today:string){
  if(item.status==='done'||item.status==='cancelled')return 'Closed'
  if(item.dueDate && item.dueDate<today)return 'Overdue'
  if(item.startDate && item.startDate>today)return 'Upcoming'
  if(item.startDate || item.status==='in_progress'||item.status==='in_review')return 'Current'
  return 'Unscheduled'
}

// Traverse each reachable issue once, retaining its shortest distance.
export function dependencyTrace(tickets:WorkItem[],current:string,blockers:string[],parentId?:string|null){
  const byId=new Map(tickets.map(t=>[t.id,t]))
  const prerequisites=new Map<string,string[]>()
  const dependents=new Map<string,string[]>()
  function connect(issue:string,requires:string){
    if(!prerequisites.has(issue))prerequisites.set(issue,[])
    if(!dependents.has(requires))dependents.set(requires,[])
    prerequisites.get(issue)!.push(requires)
    dependents.get(requires)!.push(issue)
  }
  // Match validRelations, including the unsaved parent and blocker choices.
  for(const ticket of [...tickets.filter(t=>t.id!==current),{id:current,parentId,blockers}]){
    if(ticket.parentId)connect(ticket.parentId,ticket.id)
    for(const id of ticket.blockers??[])connect(ticket.id,id)
  }
  function walk(adjacent:(id:string)=>string[]){
    const seen=new Set([current])
    const queue=[{id:current,depth:0}]
    for(const {id,depth} of queue){
      for(const next of adjacent(id)){
        if(seen.has(next))continue
        seen.add(next)
        queue.push({id:next,depth:depth+1})
      }
    }
    return queue.slice(1).map(({id,depth})=>({id,depth,item:byId.get(id)}))
  }
  const upstream=walk(id=>prerequisites.get(id)??[])
  const downstream=walk(id=>dependents.get(id)??[])
  return {upstream,downstream,invalidParents:new Set(upstream.map(entry=>entry.id)),cycleRisks:new Set(downstream.map(entry=>entry.id))}
}
