import { z } from 'zod'
import { draftSchema, graphSchema, workflowIdSchema, type SavedDraft } from './model'

const maxBytes = 8 * 1024 * 1024
export const workflowKey = (userId: string) => 'taskflow:workflow:v1:' + encodeURIComponent(userId)
export const creationKey = (userId: string) => workflowKey(userId) + ':creation'

const entry = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('created'), title: z.string().max(160), taskId: z.uuid() }),
  ...(['pending', 'failed', 'uncertain'] as const).map(status => z.strictObject({
    status: z.literal(status), title: z.string().max(160), message: z.string().max(240),
  })),
])
const ledgerSchema = z.strictObject({ version: z.literal(1), entries: z.record(workflowIdSchema, entry) })
export type CreationEntry = z.infer<typeof entry>
export type CreationLedger = z.infer<typeof ledgerSchema>['entries']

export function parseWorkflowImport(text: string) {
  if (text.length > maxBytes) throw Error('This workflow file is too large.')
  let json: unknown
  try { json = JSON.parse(text) } catch { throw Error('This file is not valid JSON.') }
  const legacy = graphSchema.safeParse(json)
  const value = draftSchema.safeParse(legacy.success ? { graph: legacy.data, review: [] } : json)
  if (!value.success) throw Error('Choose a valid version 1 TaskFlow workflow JSON file.')
  const ids = [...value.data.graph.nodes, ...value.data.graph.edges].map(item => item.id)
  if (new Set(ids).size !== ids.length) throw Error('This file contains duplicate IDs. Correct those IDs before importing.')
  const reviewIds = value.data.review.map(ticket => ticket.nodeId)
  const tasks = new Set(value.data.graph.nodes.filter(node => node.kind === 'task').map(node => node.id))
  if (new Set(reviewIds).size !== reviewIds.length || reviewIds.some(id => !tasks.has(id))) {
    throw Error('This file contains invalid ticket references. Re-export the workflow after reviewing its tickets.')
  }
  return value.data
}

export function readDraft(storage: Storage, userId: string) {
  const text = storage.getItem(workflowKey(userId))
  if (!text) return undefined
  if (text.length > maxBytes) throw Error('The saved workflow is too large.')
  return parseWorkflowImport(text)
}

export function saveDraft(storage: Storage, userId: string, draft: SavedDraft) {
  const text = JSON.stringify(draftSchema.parse(draft))
  if (text.length > maxBytes) throw Error('The workflow is too large to save.')
  storage.setItem(workflowKey(userId), text)
}

export function readLedger(storage: Storage, userId: string): CreationLedger {
  const text = storage.getItem(creationKey(userId))
  if (!text) return Object.create(null) as CreationLedger
  if (text.length > maxBytes) throw Error('The creation history is too large.')
  const { entries } = ledgerSchema.parse(JSON.parse(text))
  return Object.assign(Object.create(null) as CreationLedger, entries)
}

export function writeLedger(storage: Storage, userId: string, entries: CreationLedger) {
  const text = JSON.stringify({ version: 1, entries })
  if (text.length > maxBytes) throw Error('The creation history is too large.')
  storage.setItem(creationKey(userId), text)
}
