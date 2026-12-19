import {z} from 'zod'
import { workKinds } from './project-work'
import { issueStatuses as taskStatuses } from './issue-workflow'
import { taskPriorities } from './tasks'

export const columns=['Reference','Labels','Assignee','Points','Due date','Priority'] as const
export const hiddenSchema=z.array(z.enum(columns)).max(columns.length)
export type Hidden=z.infer<typeof hiddenSchema>

const filters = z.strictObject({
  label:z.string().max(32).default(''),
  search:z.string().max(120), kind:z.enum(['',...workKinds]), priority:z.enum(['',...taskPriorities]),
  status:z.union([z.enum(['',...taskStatuses]),z.uuid()]), assignee:z.union([z.enum(['','none','owner']),z.uuid()]),
  sprint:z.union([z.enum(['','none']),z.uuid()]), epic:z.union([z.enum(['','none']),z.uuid()]),
  sort:z.enum(['Title','Priority','Due date','Points']),
})
export type Filters = z.infer<typeof filters>
export const swimlanes = ['Priority','Assignee','Type','Sprint','Epic'] as const
export type Swimlane = typeof swimlanes[number]
export const sharedView = z.strictObject({version:z.literal(1),filters,swimlane:z.enum(swimlanes).optional(),board:z.boolean(),grouped:z.boolean(),hidden:hiddenSchema.optional()})
export type SharedView = z.infer<typeof sharedView>

export const viewInput=z.strictObject({name:z.string().trim().min(1).max(40),layout:sharedView})
export type ProjectView=z.infer<typeof viewInput> & {id:string}
