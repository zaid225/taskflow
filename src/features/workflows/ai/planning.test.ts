// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { makePlanningContext, normalizeModelPlan, resolveProposal, type PlanningRequest } from '../../../../shared/workflows/ai-planning'
import { analyzeGraph } from '../../../../shared/workflows/graph'
import { makeNode, type PlanGraph } from '../model'
import { examplePlan } from './example-plan'
import { comparePlan, planningHistoryKey, readPlanningHistory, recordApproval, savePlanningHistory } from './planning-history'

const brief: PlanningRequest['brief'] = { description: 'Build release checks', stack: '', constraints: '', objective: '', deadline: '', depth: 'quick', maxTasks: 2 }
const reply = {
  title: 'Release planning notes', summary: 'Add observable verification.', goals: [], assumptions: [], questions: [], risks: [], explanations: [],
}
function baseline() {
  const start = { ...makeNode('start', { x: 0, y: 0 }, 'Release start'), id: 'start' }
  const build = { ...makeNode('task', { x: 240, y: 0 }, 'Build release'), id: 'build', description: 'Original description' }
  const verify = { ...makeNode('task', { x: 480, y: 0 }, 'Verify release'), id: 'verify', description: 'Unrelated private context', notes: 'Internal notes' }
  const graph: PlanGraph = {
    version: 1, nodes: [start, build, verify], edges: [
      { id: 'first', source: 'start', target: 'build', label: '' },
      { id: 'second', source: 'build', target: 'verify', label: '' },
    ],
  }
  return graph
}

beforeEach(() => localStorage.clear())

it('normalizes a scoped refinement and retains unrelated fields and edges by reference', () => {
  const base = baseline()
  const selected = ['build']
  const request = { consent: true as const, action: 'acceptance' as const, brief, selected, canvas: makePlanningContext(base, selected) }
  expect(request.canvas.nodes[2]).toMatchObject({ title: 'Existing task', description: '', notes: '' })
  const raw = {
    ...reply,
    nodes: [{ ref: 's1', kind: 'end', title: 'Unexpected mutation', description: 'Do not replace', priority: 'high',
      dueDate: '2030-01-01', acceptance: 'Tests must pass', estimate: '1 month', notes: 'Private text' }],
    edges: [],
  }
  const proposal = normalizeModelPlan(raw, request, 'mock')
  const resolved = resolveProposal(base, proposal, 'refine').graph!
  expect(resolved.nodes[1]).toEqual({ ...base.nodes[1], acceptance: 'Tests must pass' })
  expect(resolved.nodes[2]).toBe(base.nodes[2])
  expect(resolved.edges[0]).toBe(base.edges[0])
  expect(() => normalizeModelPlan({ ...raw, nodes: [{ ...raw.nodes[0], ref: 's2' }] }, request, 'mock')).toThrow()
  expect(resolveProposal(base, { ...proposal, graph: { ...proposal.graph, nodes: [base.nodes[2]] } }, 'refine').issues[0]).toMatch(/scope/)
})

it('protects invalid dependency changes and merge conflicts', () => {
  const base = baseline()
  const request = { consent: true as const, action: 'dependencies' as const, brief, selected: ['build', 'verify'], canvas: base }
  expect(() => normalizeModelPlan({ ...reply, nodes: [], edges: [{ source: 's2', target: 's1', label: '' }] }, request, 'mock')).toThrow()
  expect(() => normalizeModelPlan({ ...reply, nodes: [], edges: [{ source: 's1', target: 's3', label: '' }] }, request, 'mock')).toThrow()
  const proposal = examplePlan(brief)
  const merged = resolveProposal(base, proposal, 'merge').graph!
  expect(merged.nodes.slice(0, base.nodes.length)).toEqual(base.nodes)
  expect(analyzeGraph(merged).issues).toEqual([])
  const repeated = resolveProposal(merged, proposal, 'merge')
  expect(repeated.graph).toBeUndefined()
  expect(repeated.issues.join(' ')).toContain('Duplicate ID')
})

it('stores only versioned approved records, compares snapshots, and isolates them per account', () => {
  const proposal = examplePlan(brief)
  const history = recordApproval(proposal, proposal.graph, 'replace', 'Built-in example')
  savePlanningHistory(localStorage, 'alice', [history])
  expect(readPlanningHistory(localStorage, 'alice')).toEqual([history])
  expect(readPlanningHistory(localStorage, 'bob')).toEqual([])
  expect(comparePlan({ version: 1, nodes: [], edges: [] }, history.graph).added).toBe(history.graph.nodes.length + history.graph.edges.length)
  localStorage.setItem(planningHistoryKey('bob'), '{"version":2,"records":[]}')
  expect(() => readPlanningHistory(localStorage, 'bob')).toThrow()
})

it('keeps the configured maximum and clearly identifies deterministic example output', () => {
  const proposal = examplePlan({ ...brief, maxTasks: 1 })
  expect(proposal.provider).toBe('example')
  expect(proposal.graph.nodes.filter(node => node.kind === 'task')).toHaveLength(1)
  expect(() => examplePlan({ ...brief, maxTasks: 0 })).toThrow()
})
