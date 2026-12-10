import { describe, expect, it } from 'vitest'
import { analyzeGraph, analyzeImpact, generateTickets } from './graph'
import { addConnection, graphHistory, removeItem, type GraphHistory } from './history'
import { emptyGraph, makeNode, type PlanGraph, type PlanNode } from './model'
import { templateNames, workflowTemplate } from './templates'

function node(id: string, kind: PlanNode['kind'] = 'task', title = 'Step ' + id): PlanNode {
  return { ...makeNode(kind, { x: 0, y: 0 }, title), id }
}

function graph(nodes: PlanNode[], connections: [string, string, string?][]): PlanGraph {
  return { version: 1, nodes, edges: connections.map(([source, target, label = ''], i) => ({ id: 'e' + i, source, target, label })) }
}

describe('workflow graph', () => {
  it('validates every template and creates only actionable task drafts', () => {
    expect(templateNames).toHaveLength(6)
    for (const name of templateNames) {
      const plan = workflowTemplate(name)
      const result = analyzeGraph(plan)
      expect(result.issues).toEqual([])
      expect(generateTickets(result)).toHaveLength(plan.nodes.filter(node => node.kind === 'task').length)
    }
  })

  it('topologically orders tasks, derives nearest predecessors, and identifies impact and the longest path', () => {
    const result = analyzeGraph(graph([
      node('b'), node('s', 'start'), node('p', 'approval'), node('a'), node('e', 'end'),
    ], [['s', 'a'], ['a', 'p'], ['p', 'b'], ['b', 'e']]))
    expect(result.issues).toEqual([])
    expect(result.order).toEqual(['s', 'a', 'p', 'b', 'e'])
    expect(result.longest).toEqual(result.order)
    const tickets = generateTickets(result)
    expect(tickets.map(ticket => ticket.draft.nodeId)).toEqual(['a', 'b'])
    expect(tickets[1].dependencies).toEqual(['a'])
    expect(analyzeImpact('a', result)).toEqual({ dependencies: [], dependents: ['b'] })
  })

  it('keeps both branches as alternatives at a decision and where paths converge', () => {
    const result = analyzeGraph(graph([
      node('s', 'start'), node('pre'), node('d', 'decision'), node('yes'), node('no'), node('final'),
    ], [['s', 'pre'], ['pre', 'd'], ['d', 'yes', 'Yes'], ['d', 'no', 'No'], ['yes', 'final'], ['no', 'final']]))
    expect(result.issues).toEqual([])
    const tickets = generateTickets(result)
    expect(tickets.find(ticket => ticket.draft.nodeId === 'yes')).toMatchObject({ branchReview: true, alternatives: ['pre'] })
    expect(tickets.find(ticket => ticket.draft.nodeId === 'final')).toMatchObject({
      dependencies: [], alternatives: ['yes', 'no'], branchReview: true,
    })
  })

  it('reports missing references, duplicate IDs and connections, invalid roles, decisions, orphans, and cycles', () => {
    const malformed = graph([
      node('s', 'start'), node('d', 'decision', ''), node('a'), node('a'), node('b'), node('e', 'end'),
    ], [['s', 'd'], ['d', 'a', 'Yes'], ['d', 'a', 'yes'], ['a', 'a'], ['a', 's'], ['e', 'missing'], ['e', 'a']])
    const result = analyzeGraph(malformed)
    expect(result.issues.join('\n')).toMatch(/duplicate id/i)
    for (const issue of ['Enter a title', 'distinct labels', 'duplicate connection', 'loops back', 'missing step', 'Orphan task', 'Unreachable step', 'cannot have incoming', 'cannot have outgoing', 'directed cycle']) {
      expect(result.issues.join('\n')).toContain(issue)
    }
    expect(result.order).toEqual([])
    expect(generateTickets(result)).toEqual([])
  })

  it('connects and deletes steps with undo and redo, keeping node and edge history together', () => {
    let history: GraphHistory = { past: [], current: emptyGraph, future: [] }
    history = graphHistory(history, current => ({ ...current, nodes: [node('s', 'start'), node('a')] }))
    history = graphHistory(history, current => addConnection(current, 's', 'a'))
    expect(history.current.edges).toHaveLength(1)
    expect(addConnection(history.current, 's', 'a')).toBe(history.current)
    expect(addConnection(history.current, 'a', 'a')).toBe(history.current)
    history = graphHistory(history, current => removeItem(current, { kind: 'node', id: 'a' }))
    expect(history.current.nodes).toHaveLength(1)
    expect(history.current.edges).toEqual([])
    history = graphHistory(history, 'undo')
    expect(history.current.edges).toHaveLength(1)
    history = graphHistory(history, 'redo')
    expect(history.current.edges).toEqual([])
  })
})

it('validates phase membership and keeps steps when their group is deleted', () => {
  const original = graph([node('s', 'start'), node('p', 'phase'), { ...node('a'), phaseId: 'p' }], [['s', 'p'], ['p', 'a']])
  expect(analyzeGraph(original).issues).toEqual([])
  expect(analyzeGraph({ ...original, nodes: [node('s', 'start'), node('p'), { ...node('a'), phaseId: 'p' }] }).issues.join(' '))
    .toContain('invalid group')
  const removed = removeItem(original, { kind: 'node', id: 'p' })
  expect(removed.nodes.map(n => n.id)).toEqual(['s', 'a'])
  expect(removed.nodes[1].phaseId).toBeUndefined()
})
