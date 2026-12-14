import { issueStatuses, links } from './issue-workflow'
import { z } from 'zod'
import { taskPriorities, taskStatuses, type TaskStatus } from './tasks'

export const workKinds = ['ticket', 'sprint', 'epic'] as const
export const newProject = z.strictObject({id: z.uuid(), name: z.string().trim().min(2).max(100)})
const issueLabels = z.array(z.string().trim().min(1).max(32).regex(/^[^,]+$/)).max(8)
export const newWork = z.strictObject({labels:issueLabels.optional(), id: z.uuid(), kind: z.enum(workKinds), title: z.string().trim().min(3).max(160)})
export const statusChange = z.strictObject({status: z.enum(taskStatuses)})
export const projectAccess = z.strictObject({member: z.uuid(), grant: z.boolean()})
export interface OrgProject {id: string; name: string; status: TaskStatus}
export const issueFields = z.strictObject({
  title: newWork.shape.title,
  ...links,
  status: z.enum(issueStatuses),
  description: z.string().trim().max(2000),
  priority: z.enum(taskPriorities),
  assignee: z.union([z.literal('owner'), z.uuid()]).nullable(),
  startDate: z.iso.date().nullable(),
  dueDate: z.iso.date().nullable(),
  points: z.int().min(0).max(100).nullable(),
  labels: issueLabels,
  revision: z.int().positive(),
}).refine(v => !v.startDate || !v.dueDate || v.startDate <= v.dueDate, {
  message: 'Due date must be on or after the start date.', path: ['dueDate'],
})
export const workChange = z.union([issueFields, statusChange.extend({ status:z.enum(issueStatuses), revision: z.int().positive().optional() })])
export type WorkChange = z.infer<typeof workChange>
export type WorkItem = z.infer<typeof newWork> & z.infer<typeof issueFields> & { sprint?:string|null; epic?:string|null }
export interface ProjectContents {images?:boolean; reviews?:boolean;advanced?:boolean; following?:string[];rules?:import('./workspace-tools').WorkflowSettings; items: WorkItem[]; members: string[]}

export const repositoryName = z.string().max(140).regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/)
export const connectRepo = z.strictObject({ repository: repositoryName.nullable() })
export const assignment = z.strictObject({ ticket: z.uuid(), field: z.enum(['sprint','epic']), target: z.uuid().nullable() })
export const importIssue = z.strictObject({ repository: repositoryName, number: z.int().positive(), title: z.string().trim().min(1).max(512) })
export interface PlanningData {
  repository: string | null
  tickets: { ticket: string; sprint: string | null; epic: string | null; source: string | null }[]
}

export const commentInput = z.strictObject({
  id: z.uuid(), body: z.string().trim().min(1).max(1500), parent: z.uuid().nullable(),
})
export type CommentInput = z.infer<typeof commentInput>
export type IssueComment = CommentInput & { author:string; createdAt:string }
export type WorkspaceIssue = Pick<WorkItem,'id'|'title'|'status'|'priority'|'dueDate'|'startDate'|'kind'|'assignee'|'labels'> & {project:string; projectId:string}
export type InboxEntry = Pick<IssueComment,'id'|'body'|'createdAt'> & {following?:boolean;read:boolean;projectId:string;project:string;itemId:string;title:string}

export const rollover = z.strictObject({
  source:z.uuid(),
  target:z.uuid(),
  tickets:z.array(z.uuid()).min(1).max(80),
}).refine(input=>input.source!==input.target && new Set(input.tickets).size===input.tickets.length)
export type Rollover = z.infer<typeof rollover>
