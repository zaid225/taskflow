import { z } from 'zod'

export const issueStatuses=['backlog','todo','in_progress','in_review','done','cancelled'] as const
export type IssueStatus=typeof issueStatuses[number]
export const issueNames={backlog:'Backlog',todo:'To Do',in_progress:'In Progress',in_review:'In Review',done:'Done',cancelled:'Cancelled'}
export const extraStatus=z.enum(['backlog','in_review','cancelled'])
export function storedStatus(status:IssueStatus) {
  if(status==='in_review') return {status:'in_progress',stage:status} as const
  if(status==='backlog'||status==='cancelled') return {status:'todo',stage:status} as const
  return {status,stage:null}
}
export const subscription=z.strictObject({following:z.boolean()})
export const links={
  parentId:z.uuid().nullable().optional(),
  blockers:z.array(z.uuid()).max(24).refine(ids=>new Set(ids).size===ids.length).optional(),
}
type Node={id:string;kind:string;parentId?:string|null;blockers?:string[]}

// A parent depends on its children. A blocked issue depends on its prerequisites.
export function validRelations(items:Node[],change:Node) {
  const nodes=new Map(items.map(n=>[n.id,n]))
  if(!nodes.has(change.id)) return false
  nodes.set(change.id,change)
  const edges=new Map<string,string[]>()
  for(const n of nodes.values()) edges.set(n.id,[])
  for(const n of nodes.values()){
    if(n.kind!=='ticket' && (n.parentId||n.blockers?.length)) return false
    if(n.parentId){
      if(nodes.get(n.parentId)?.kind!=='ticket') return false
      edges.get(n.parentId)!.push(n.id)
    }
    for(const id of n.blockers??[]){
      if(nodes.get(id)?.kind!=='ticket') return false
      edges.get(n.id)!.push(id)
    }
  }
  const degree=new Map([...nodes.keys()].map(id=>[id,0]))
  for(const list of edges.values()) for(const id of list) degree.set(id,degree.get(id)!+1)
  const queue=[...nodes.keys()].filter(id=>!degree.get(id))
  for(const key of queue) for(const id of edges.get(key)!){
    degree.set(id,degree.get(id)!-1)
    if(!degree.get(id)) queue.push(id)
  }
  return queue.length===nodes.size
}
