import { issueStatuses, links } from './issue-workflow'
import { z } from 'zod'
import { taskPriorities, taskStatuses, type TaskStatus } from './tasks'

export const workKinds = ['ticket', 'sprint', 'epic'] as const
export const issuePageQuery = z.strictObject({
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  search: z.string().trim().max(120).refine(text => !text.includes('\0')).optional(),
  status: z.enum(issueStatuses).optional(),
  priority: z.enum(taskPriorities).optional(),
})
export type IssuePageQuery = z.infer<typeof issuePageQuery>

export const newProject = z.strictObject({id: z.uuid(), name: z.string().trim().min(2).max(100)})
const issueLabels = z.array(z.string().trim().min(1).max(32).regex(/^[^,]+$/)).max(8)
export const newWork = z.strictObject({backlog:z.literal(true).optional(),description:z.string().trim().max(2000).optional(),labels:issueLabels.optional(), id: z.uuid(), kind: z.enum(workKinds), title: z.string().trim().min(3).max(160)})
export const createWork=newWork.extend({expectedTeam:z.uuid().optional()})
export const statusChange = z.strictObject({status: z.enum(taskStatuses)})
export const projectAccess = z.strictObject({member: z.uuid(), grant: z.boolean()})
export interface OrgProject {team?:boolean;id: string; name: string; status: TaskStatus}
function checkDateOrder(value:{startDate:string|null;dueDate:string|null}) {
  return !value.startDate || !value.dueDate || value.startDate <= value.dueDate
}
const dateOrderError = {message:'Due date must be on or after the start date.',path:['dueDate']}
const planningDateFields = {
  startDate:z.iso.date().nullable(),
  dueDate:z.iso.date().nullable(),
  revision:z.int().positive(),
}
export const planningDateChange = z.strictObject(planningDateFields).refine(checkDateOrder,dateOrderError)
export type PlanningDateChange = z.infer<typeof planningDateChange>

export const issueFields = z.strictObject({
  title: newWork.shape.title,
  ...links,
  status: z.enum(issueStatuses),
  description: z.string().trim().max(2000),
  priority: z.enum(taskPriorities),
  assignee: z.union([z.literal('owner'), z.uuid()]).nullable(),
  ...planningDateFields,
  points: z.int().min(0).max(100).nullable(),
  labels: issueLabels,
  lane:z.uuid().optional(),
  linkedProject:z.uuid().nullable().optional(),
}).refine(checkDateOrder,dateOrderError)
export const workChange = z.union([issueFields, statusChange.extend({ lane:z.uuid().optional(),status:z.enum(issueStatuses), revision: z.int().positive().optional() })])
export type WorkChange = z.infer<typeof workChange>
export type WorkItem = z.infer<typeof newWork> & Omit<z.infer<typeof issueFields>,'lane'> & { triageAccepted?:boolean;snoozedUntil?:string|null;lane?:string|null;duplicateOf?:string|null; issueKey?:string|null; issueNumber?:number|null; createdByMe?:boolean; sprint?:string|null; epic?:string|null }
export interface Contribution {id:string;title:string;team:string;name:string;key:string;status:WorkItem['status']}
export interface ProjectContents {editViews?:boolean;schedules?:boolean;githubSlug?:string;contributions?:Contribution[];manageRules?:boolean;team?:boolean;views?:import('./project-view').ProjectView[];images?:boolean; reviews?:boolean;advanced?:boolean; following?:string[];rules?:import('./workspace-tools').WorkflowSettings; items: WorkItem[]; members: string[]}

export const repositoryName = z.string().max(140).regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/)
export const connectRepo = z.strictObject({ repository: repositoryName.nullable() })
export const assignment = z.strictObject({ ticket: z.uuid(), field: z.enum(['sprint','epic']), target: z.uuid().nullable() })
export const importIssue = z.strictObject({ repository: repositoryName, number: z.int().positive(), title: z.string().trim().min(1).max(512) })
export type CycleScope = {
  committed:number;committedPoints:number;added:number;removed:number
}
export type CycleClosure = {
  id:string; source:string; title:string; target:string; targetTitle:string; closedAt:string
  completed:number; moved:number; cancelled:number
  completedPoints:number; movedPoints:number; cancelledPoints:number
  scope?:CycleScope
}
export type CycleScopeEvent = {
  id:string;ticket:string;title:string;fromCycle:string|null;toCycle:string|null;rollover:boolean;at:string
}
export interface PlanningData {
  cycleTimeline?:CycleScopeEvent[]
  cycleHistory?:CycleClosure[]
  cycleScopes?:Record<string,CycleScope>
  repository: string | null
  tickets: { ticket: string; sprint: string | null; epic: string | null; source: string | null }[]
}

export const commentInput = z.strictObject({
  id: z.uuid(), body: z.string().trim().min(1).max(1500), parent: z.uuid().nullable(),
})
export type CommentInput = z.infer<typeof commentInput>
export const commentReactionKinds = ['like','celebrate','eyes'] as const
export const commentReaction = z.strictObject({reaction:z.enum(commentReactionKinds),selected:z.boolean()})
export type CommentReaction = z.infer<typeof commentReaction>
export type IssueComment = CommentInput & {
  author:string
  createdAt:string
  reactions?:{reaction:string;count:number;selected:boolean}[]
}
export type WorkspaceIssue = Pick<WorkItem,'triageAccepted'|'snoozedUntil'|'issueKey'|'issueNumber'|'createdByMe'|'id'|'title'|'status'|'priority'|'dueDate'|'startDate'|'kind'|'assignee'|'labels'|'lane'> & {revision?:number;project:string; projectId:string; following?:boolean|null; lastComment?:string|null; team?:boolean; advanced?:boolean; laneName?:string|null}
export type InboxEntry = Pick<IssueComment,'id'|'body'|'createdAt'> & {kind?:import('./notifications').AlertKind;following?:boolean;read:boolean;projectId:string;project:string;itemId:string;title:string}

export const duplicateIssue=z.strictObject({target:z.uuid(),revision:z.int().positive()})
export const rollover = z.strictObject({
  closeRevision:z.int().positive().optional(),
  source:z.uuid(),
  target:z.uuid(),
  tickets:z.array(z.uuid()).min(1).max(80),
}).refine(input=>input.source!==input.target && new Set(input.tickets).size===input.tickets.length)
export type Rollover = z.infer<typeof rollover>

const intakeAction=z.enum(['accept','snooze','restore'])
export type IntakeAction=z.infer<typeof intakeAction>

export const bulkIssues = z.strictObject({
  items: z.array(z.strictObject({id:z.uuid(), revision:issueFields.shape.revision}))
    .min(1).max(50).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length),
  change: z.union([
    z.strictObject({triage:intakeAction}),
    z.strictObject({status:issueFields.shape.status,lane:z.uuid().optional()}),
    z.strictObject({priority:issueFields.shape.priority}),
    z.strictObject({assignee:issueFields.shape.assignee}),
  ]),
})
export type BulkIssues = z.infer<typeof bulkIssues>
