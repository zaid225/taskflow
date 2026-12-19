import { z } from 'zod'
import { taskPriorities } from '../schemas/tasks'
import { analyzeGraph } from './graph'
import { graphSchema, nodeTypes, workflowIdSchema, type PlanGraph, type PlanNode } from './model'

export const planningActions = ['generate', 'refine', 'breakdown', 'dependencies', 'acceptance', 'tests', 'risks', 'simplify'] as const
export const maxPlanningTasks = 16
export const maxPlanningNodes = 24
export const maxPlanningEdges = 48
export type PlanningAction = typeof planningActions[number]

export const looksLikeCredential = (value: string) =>
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:proj-)?|sk_(?:test|live)_|github_pat_|gh[pousr]_)[a-zA-Z0-9_-]{16,}|\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}|postgres(?:ql)?:\/\/[^\s]+:[^\s]+@/i.test(value)

export const planningBriefSchema = z.strictObject({
  description: z.string().trim().max(3000),
  stack: z.string().trim().max(400),
  objective: z.string().trim().max(600),
  constraints: z.string().trim().max(1200),
  deadline: z.union([z.literal(''), z.iso.date()]),
  depth: z.enum(['quick', 'standard', 'detailed']),
  maxTasks: z.number().int().min(1).max(maxPlanningTasks),
})

export const planningRequestSchema = z.strictObject({
  consent: z.literal(true, 'Confirm permission for one provider request.'),
  action: z.enum(planningActions),
  brief: planningBriefSchema,
  canvas: graphSchema.nullable(),
  selected: z.array(workflowIdSchema).max(8),
}).superRefine((value, ctx) => {
  const fail = (message: string, field: string) => ctx.addIssue({ code: 'custom', message, path: [field] })
  if (looksLikeCredential(JSON.stringify(value.brief))
    || value.canvas?.nodes.some(node => value.selected.includes(node.id) && looksLikeCredential(JSON.stringify(node)))
    || value.canvas?.edges.some(edge => value.selected.includes(edge.source) && value.selected.includes(edge.target) && looksLikeCredential(edge.label))) {
    fail('Remove credentials or connection strings before sending a brief.', 'brief')
  }
  if (value.action === 'generate') {
    if (!value.brief.description) fail('Enter a project or feature description.', 'brief')
    if (value.canvas || value.selected.length) fail('Generation does not need an existing canvas.', 'canvas')
    return
  }
  if (!value.canvas || !value.selected.length || new Set(value.selected).size !== value.selected.length
    || value.selected.some(id => !value.canvas?.nodes.some(node => node.id === id))) {
    fail('Choose one to eight distinct steps on an existing canvas.', 'selected')
    return
  }
  if (analyzeGraph(value.canvas).issues.length) fail('Resolve existing canvas issues before refining its steps.', 'canvas')
})
export type PlanningRequest = z.infer<typeof planningRequestSchema>
export type PlanningBrief = z.infer<typeof planningBriefSchema>

const shortList = z.array(z.string().trim().min(1).max(300)).max(8)
const summaryFields = {
  title: z.string().trim().min(3).max(120),
  summary: z.string().trim().min(1).max(800),
  goals: shortList,
  assumptions: shortList,
  questions: shortList,
  risks: shortList,
  explanations: shortList,
}
const reference = z.string().regex(/^[ns][1-9][0-9]{0,2}$/)
const wireNode = z.strictObject({
  ref: reference,
  kind: z.enum(nodeTypes),
  title: z.string().trim().min(3).max(160),
  description: z.string().max(900),
  priority: z.enum(taskPriorities),
  dueDate: z.union([z.literal(''), z.iso.date()]),
  acceptance: z.string().max(650),
  estimate: z.string().max(80),
  notes: z.string().max(400),
})
export const modelPlanSchema = z.strictObject({
  ...summaryFields,
  nodes: z.array(wireNode).max(maxPlanningNodes),
  edges: z.array(z.strictObject({ source: reference, target: reference, label: z.string().trim().max(80) })).max(maxPlanningEdges),
})
export const proposalSchema = z.strictObject({
  ...summaryFields,
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  provider: z.enum(['openai', 'openrouter', 'example']),
  model: z.string().min(1).max(100),
  action: z.enum(planningActions),
  scope: z.array(workflowIdSchema).max(8),
  graph: graphSchema,
})
export type PlanningProposal = z.infer<typeof proposalSchema>

export function makePlanningContext(canvas: PlanGraph, selected: string[]): PlanGraph {
  const editable = new Set(selected)
  return {
    ...canvas,
    nodes: canvas.nodes.map(node => ({ ...node,
      title: editable.has(node.id) ? node.title : 'Existing ' + node.kind,
      description: editable.has(node.id) ? node.description.slice(0, 900) : '',
      acceptance: editable.has(node.id) ? node.acceptance.slice(0, 650) : '',
      dueDate: editable.has(node.id) ? node.dueDate : '',
      estimate: '', notes: '',
    })),
  }
}

export function refineNode(original: PlanNode, proposed: PlanNode, action: PlanningAction): PlanNode {
  if (action === 'acceptance' || action === 'tests') return { ...original, acceptance: proposed.acceptance }
  if (action === 'refine' || action === 'simplify') return { ...original, title: proposed.title, description: proposed.description }
  return original
}

export function resolveProposal(base: PlanGraph, proposal: PlanningProposal, operation: 'replace' | 'merge' | 'refine') {
  const patch = proposal.graph
  if (operation === 'refine' && proposal.action === 'generate' || operation !== 'refine' && proposal.action !== 'generate') {
    return { issues: ['The proposal does not match the requested action.'] }
  }
  if (operation === 'refine' && (proposal.scope.length === 0 || proposal.scope.some(id => !base.nodes.some(node => node.id === id)))) {
    return { issues: ['The original selection has changed. Generate a new refinement.'] }
  }
  const patchIds = [...patch.nodes, ...patch.edges].map(item => item.id)
  if (new Set(patchIds).size !== patchIds.length) return { issues: ['The proposal contains duplicate IDs.'] }
  if (operation === 'merge' && analyzeGraph(patch).issues.length) return { issues: analyzeGraph(patch).issues }
  const original = new Map(base.nodes.map(node => [node.id, node]))
  const allowed = new Set(proposal.scope)
  if (operation === 'refine') {
    for (const node of patch.nodes) {
      const isExisting = original.has(node.id)
      if (isExisting ? !allowed.has(node.id) : proposal.action !== 'breakdown') {
        return { issues: ['A refinement contains a step outside its approved scope.'] }
      }
    }
    const added = new Set(patch.nodes.filter(node => !original.has(node.id)).map(node => node.id))
    if (patch.edges.some(edge => ![edge.source, edge.target].every(id => allowed.has(id) || added.has(id)))) {
      return { issues: ['A proposed connection crosses the refinement scope.'] }
    }
  }
  const existingUpdate = new Map(patch.nodes.filter(node => original.has(node.id)).map(node => [node.id, node]))
  const offset = operation === 'merge' && base.nodes.length ? Math.max(...base.nodes.map(node => node.position.x)) + 250 : 0
  const candidate: PlanGraph = operation === 'replace' ? patch : {
    version: 1,
    nodes: operation === 'merge'
      ? [...base.nodes, ...patch.nodes.map(node => ({ ...node, position: { ...node.position, x: node.position.x + offset } }))]
      : [...base.nodes.map(node => {
        const update = existingUpdate.get(node.id)
        return update ? refineNode(node, update, proposal.action) : node
      }), ...patch.nodes.filter(node => !original.has(node.id))],
    edges: [...base.edges, ...patch.edges],
  }
  if (!graphSchema.safeParse(candidate).success) return { issues: ['The result exceeds the canvas size or position limits.'] }
  const issues = analyzeGraph(candidate).issues
  return issues.length ? { issues } : { graph: candidate, issues }
}

export function normalizeModelPlan(raw: unknown, input: PlanningRequest, model: string, provider: PlanningProposal['provider'] = 'openrouter') {
  const plan = modelPlanSchema.parse(raw)
  if (looksLikeCredential(JSON.stringify(plan))) throw Error('Unsafe proposal content')
  const { nodes, edges, ...notes } = plan
  const known = new Map<string, string>(input.selected.map((id, i) => ['s' + (i + 1), id]))
  const unique = new Set<string>()
  let proposedTasks = 0
  const patch: PlanGraph = { version: 1, nodes: [], edges: [] }
  const base = input.canvas
  for (const node of nodes) {
    if (unique.has(node.ref)) throw Error('Duplicate node reference')
    unique.add(node.ref)
    const original = base?.nodes.find(candidate => candidate.id === known.get(node.ref))
    const canEdit = ['refine', 'acceptance', 'tests', 'simplify'].includes(input.action)
    if (node.ref.startsWith('s') && (!original || !canEdit)) throw Error('Invalid selection reference')
    if (node.ref.startsWith('n') && input.action !== 'generate' && (input.action !== 'breakdown' || node.kind !== 'task')) throw Error('Unexpected new step')
    if (!original && node.kind === 'task') proposedTasks++
    const id = original?.id ?? crypto.randomUUID()
    known.set(node.ref, id)
    const index = patch.nodes.length
    const step = {
      id, kind: node.kind, title: node.title, description: node.description, priority: node.priority,
      dueDate: node.dueDate, acceptance: node.acceptance, estimate: node.estimate, notes: node.notes, position: { x: (index % 4) * 245, y: Math.floor(index / 4) * 145 + (base ? 160 : 0) },
    }
    patch.nodes.push(original ? refineNode(original, step, input.action) : step)
  }
  if (proposedTasks > input.brief.maxTasks || (input.action === 'generate' && !proposedTasks)) throw Error('Invalid task count')
  if (edges.length && !['generate', 'breakdown', 'dependencies'].includes(input.action)) throw Error('Unexpected edge changes')
  for (const edge of edges) {
    const source = known.get(edge.source), target = known.get(edge.target)
    if (!source || !target) throw Error('Unresolved edge references')
    patch.edges.push({ id: crypto.randomUUID(), source, target, label: edge.label })
  }
  const proposal = proposalSchema.parse({
    ...notes, id: crypto.randomUUID(), createdAt: new Date().toISOString(), provider, model,
    action: input.action, scope: input.selected, graph: patch,
  })
  const result = resolveProposal(base ?? { version: 1, nodes: [], edges: [] }, proposal, base ? 'refine' : 'replace')
  if (!result.graph) throw Error('Invalid workflow structure')
  return proposal
}
