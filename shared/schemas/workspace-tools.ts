import { z } from 'zod'
import { taskStatuses, taskPriorities } from './tasks'

export const documentInput = z.strictObject({
  id:z.uuid(), title:z.string().trim().min(2).max(120),
  body:z.string().max(8000), revision:z.int().min(0),
})
export type DocumentInput = z.infer<typeof documentInput>
export type DocumentSummary = Omit<DocumentInput,'body'> & {updatedAt:string}
export const markRead = z.strictObject({ids:z.array(z.uuid()).min(1).max(50)})
const name=z.string().trim().min(1).max(32).regex(/^[^,\r\n]+$/)
export const statusColors=['gray','indigo','green','amber','rose','sky','violet'] as const
export type StatusColor=typeof statusColors[number]
export const workflowSettings = z.strictObject({
  revision:z.int().min(0),
  colors:z.record(z.enum(taskStatuses),z.enum(statusColors)).optional(),
  names:z.record(z.enum(taskStatuses),name),
  labels:z.array(z.strictObject({name,group:name,color:z.enum(statusColors).optional(),description:z.string().trim().max(120).optional()})).max(32),
  rule:z.strictObject({contains:name,priority:z.enum(taskPriorities)}).nullable(),
}).refine(input=>new Set(Object.values(input.names).map(v=>v.toLowerCase())).size===taskStatuses.length,
  'Status names must be distinct.')
  .refine(input=>new Set(input.labels.map(v=>v.name.toLowerCase())).size===input.labels.length,
    'Label names must be unique.')
export type WorkflowSettings=z.infer<typeof workflowSettings>
export const defaultSettings:WorkflowSettings={
  revision:0,names:{todo:'To Do',in_progress:'In Progress',done:'Done'},labels:[],rule:null,
}
