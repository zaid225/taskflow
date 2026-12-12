import { z } from 'zod'
import { taskStatuses, type TaskStatus } from './tasks'

export const workKinds = ['ticket', 'sprint', 'epic'] as const
export const newProject = z.strictObject({id: z.uuid(), name: z.string().trim().min(2).max(100)})
export const newWork = z.strictObject({id: z.uuid(), kind: z.enum(workKinds), title: z.string().trim().min(3).max(160)})
export const statusChange = z.strictObject({status: z.enum(taskStatuses)})
export const projectAccess = z.strictObject({member: z.uuid(), grant: z.boolean()})
export interface OrgProject {id: string; name: string; status: TaskStatus}
export interface WorkItem {id: string; title: string; kind: typeof workKinds[number]; status: TaskStatus}
export interface ProjectContents {items: WorkItem[]; members: string[]}
