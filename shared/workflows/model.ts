import { z } from 'zod'
import { taskPriorities } from '../schemas/tasks'

export const nodeTypes = ['start', 'task', 'decision', 'approval', 'milestone', 'phase', 'end'] as const
export const nodeLabels = {
  start: 'Start', task: 'Task', decision: 'Decision', approval: 'Approval',
  milestone: 'Milestone', phase: 'Group / Phase', end: 'End',
}
export const maxNodes = 100
export const maxEdges = 300
export const workflowIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
  .refine(id => !Object.hasOwn(Object.prototype, id), 'Use a non-reserved workflow ID.')
const id = workflowIdSchema
const coordinate = z.number().min(-100_000).max(100_000)
export const ticketFields = z.strictObject({
  title: z.string().max(160),
  description: z.string().max(10_000),
  priority: z.enum(taskPriorities),
  dueDate: z.union([z.literal(''), z.iso.date()]),
  acceptance: z.string().max(2_000),
  estimate: z.string().max(80),
})
const nodeSchema = ticketFields.extend({
  id, kind: z.enum(nodeTypes), phaseId: id.optional(), notes: z.string().max(2_000),
  position: z.strictObject({ x: coordinate, y: coordinate }),
})
const edgeSchema = z.strictObject({ id, source: id, target: id, label: z.string().max(80) })
export const graphSchema = z.strictObject({
  version: z.literal(1),
  nodes: z.array(nodeSchema).max(maxNodes),
  edges: z.array(edgeSchema).max(maxEdges),
})
export const reviewSchema = z.array(ticketFields.extend({ nodeId: id, selected: z.boolean() })).max(maxNodes)
export const draftSchema = z.strictObject({ graph: graphSchema, review: reviewSchema })

export type PlanNode = z.infer<typeof nodeSchema>
export type PlanEdge = z.infer<typeof edgeSchema>
export type PlanGraph = z.infer<typeof graphSchema>
export type ReviewTicket = z.infer<typeof reviewSchema>[number]
export type SavedDraft = z.infer<typeof draftSchema>
export const emptyGraph: PlanGraph = { version: 1, nodes: [], edges: [] }

export function makeNode(kind: PlanNode['kind'], position: PlanNode['position'], title = nodeLabels[kind]): PlanNode {
  return {
    id: crypto.randomUUID(), kind, position, title, description: '', priority: 'medium',
    dueDate: '', acceptance: '', estimate: '', notes: '',
  }
}
