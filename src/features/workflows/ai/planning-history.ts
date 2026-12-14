import { z } from 'zod'
import { graphSchema, type PlanGraph } from '../../../../shared/workflows/model'
import { analyzeGraph } from '../../../../shared/workflows/graph'
import { looksLikeCredential, proposalSchema, type PlanningProposal } from '../../../../shared/workflows/ai-planning'

const item = z.strictObject({
  proposalId: proposalSchema.shape.id,
  title: proposalSchema.shape.title,
  createdAt: proposalSchema.shape.createdAt,
  approvedAt: z.iso.datetime(),
  promptSummary: z.string().max(160),
  provider: proposalSchema.shape.provider,
  model: proposalSchema.shape.model,
  operation: z.enum(['replace', 'merge', 'refine']),
  graph: graphSchema,
  changes: z.array(z.string().max(100)).max(3),
  warnings: proposalSchema.shape.risks,
})
const historySchema = z.strictObject({ version: z.literal(1), records: z.array(item).max(12) })
export type PlanningHistoryEntry = z.infer<typeof item>
export const planningHistoryKey = (userId: string) => 'taskflow:planning-history:v1:' + encodeURIComponent(userId)

export function readPlanningHistory(storage: Storage, userId: string) {
  const text = storage.getItem(planningHistoryKey(userId))
  if (!text) return []
  if (text.length > 4 * 1024 * 1024) throw Error('Planning history is too large')
  const history = historySchema.parse(JSON.parse(text))
  if (looksLikeCredential(text) || history.records.some(record => analyzeGraph(record.graph).issues.length)) {
    throw Error('Planning history contains invalid entries')
  }
  return history.records
}

export function savePlanningHistory(storage: Storage, userId: string, records: PlanningHistoryEntry[]) {
  const text = JSON.stringify(historySchema.parse({ version: 1, records: records.slice(0, 12) }))
  if (looksLikeCredential(text) || text.length > 4 * 1024 * 1024) throw Error('Planning history could not be stored')
  storage.setItem(planningHistoryKey(userId), text)
}

export function recordApproval(proposal: PlanningProposal, graph: PlanGraph, operation: PlanningHistoryEntry['operation'], promptSummary: string): PlanningHistoryEntry {
  return {
    proposalId: proposal.id, title: proposal.title, createdAt: proposal.createdAt,
    approvedAt: new Date().toISOString(), promptSummary: (promptSummary + ' · ' + proposal.summary).slice(0, 160), provider: proposal.provider, model: proposal.model,
    graph, operation, warnings: proposal.risks,
    changes: [
      proposal.graph.nodes.length + ' proposed steps',
      proposal.graph.edges.length + ' proposed connections',
      proposal.scope.length + ' selected source steps',
    ],
  }
}

export function comparePlan(current: PlanGraph, saved: PlanGraph) {
  const flatten = (graph: PlanGraph) => new Map([...graph.nodes, ...graph.edges].map(step => [step.id, JSON.stringify(step)]))
  const before = flatten(current)
  const after = flatten(saved)
  return {
    added: [...after.keys()].filter(id => !before.has(id)).length,
    changed: [...after].filter(([id, value]) => before.has(id) && before.get(id) !== value).length,
    removed: [...before.keys()].filter(id => !after.has(id)).length,
  }
}
