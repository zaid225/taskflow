import {z} from 'zod'

export const recordStates={
  Release:['Planned','Shipped','Withdrawn'],
  Request:['New','Accepted','Delivered','Declined'],
  Milestone:['Planned','In progress','Reached'],
  Initiative:['Planned','In progress','Completed','Cancelled'],
  Leadership:['Assigned','Unassigned'],
  Health:['On track','At risk','Off track'],
} as const
export const recordInput=z.strictObject({
  id:z.uuid(), revision:z.int().nonnegative(),
  kind:z.enum(['Release','Request','Milestone','Health','Initiative','Leadership']),
  state:z.string().max(24), title:z.string().trim().min(2).max(120),
  lead:z.union([z.literal('owner'),z.uuid()]).nullable().optional(),
  notes:z.string().trim().max(2000), date:z.iso.date().nullable(),
  tickets:z.array(z.uuid()).max(30).refine(ids=>new Set(ids).size===ids.length),
}).refine(v=>v.kind==='Leadership'
  ? v.state===(v.lead?'Assigned':'Unassigned') && v.tickets.length===0
  : v.kind==='Initiative'||v.lead===undefined,'Invalid lead assignment.')
.refine(v=>recordStates[v.kind].some(state=>state===v.state),'Choose a valid state.')
export type ProjectRecord=z.infer<typeof recordInput>

export interface ProjectActivity {
  weeks:ProjectActivity['metrics'][]
  metrics:{completed:number;points:number;measured:number;hours:number|null}
  recent:{id:string;item:string;at:string;changed:string[];mine:boolean;before:string|null;after:string}[]
}


export const initiativeDirectoryQuery = z.strictObject({
  search:z.string().trim().max(120).refine(text=>!text.includes('\0')).optional(),
  state:z.enum(recordStates.Initiative).optional(),
  after:z.templateLiteral([z.iso.date(),':',z.uuid()]).optional(),
  limit:z.coerce.number().int().min(1).max(50).default(20),
})
export type InitiativeDirectoryQuery = z.infer<typeof initiativeDirectoryQuery>
export type InitiativeDirectory = {
  items:{
    id:string;title:string;state:typeof recordStates.Initiative[number];date:string|null;
    projectId:string;project:string;linked:number;completed:number
  }[]
  next:string|null
}
