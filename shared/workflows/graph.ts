import { createTaskSchema } from '../schemas/tasks'
import type { PlanEdge, PlanGraph, ReviewTicket } from './model'

function indexGraph(graph: PlanGraph) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const incoming = new Map<string, PlanEdge[]>([...nodes.keys()].map(id => [id, []]))
  const outgoing = new Map<string, PlanEdge[]>([...nodes.keys()].map(id => [id, []]))
  for (const edge of graph.edges) {
    if (!nodes.has(edge.source) || !nodes.has(edge.target)) continue
    incoming.get(edge.target)?.push(edge)
    outgoing.get(edge.source)?.push(edge)
  }
  return { nodes, incoming, outgoing }
}

function reachable(starts: string[], outgoing: ReturnType<typeof indexGraph>['outgoing']) {
  const seen = new Set(starts)
  const queue = [...starts]
  for (const id of queue) {
    for (const { target } of outgoing.get(id) ?? []) {
      if (!seen.has(target)) { seen.add(target); queue.push(target) }
    }
  }
  return seen
}

export function analyzeGraph(graph: PlanGraph) {
  const { nodes, incoming, outgoing } = indexGraph(graph)
  const issues: string[] = []
  const ids = new Set<string>()
  for (const item of [...graph.nodes, ...graph.edges]) {
    if (ids.has(item.id)) issues.push('Duplicate ID: ' + item.id + '. Import or recreate the duplicated item with a unique ID.')
    ids.add(item.id)
  }
  for (const node of graph.nodes) {
    const name = node.title.trim() || node.id
    if (!node.title.trim()) issues.push('Enter a title for node ' + node.id + '.')
    if (node.kind === 'task' && node.title.trim() && node.title.trim().length < 3) {
      issues.push('Task “' + name + '” needs a title of at least 3 characters.')
    }
    if (node.phaseId && (node.phaseId === node.id || node.kind === 'phase' || nodes.get(node.phaseId)?.kind !== 'phase')) {
      issues.push('Step “' + name + '” references an invalid group. Choose an existing phase or clear the group.')
    }
    const paths = outgoing.get(node.id) ?? []
    if (node.kind === 'decision') {
      const labels = paths.map(edge => edge.label.trim().toLowerCase())
      if (labels.length < 2 || labels.some(label => !label) || new Set(labels).size !== labels.length) {
        issues.push('Decision “' + name + '” needs at least two outgoing connections with distinct labels.')
      }
    }
    if (node.kind === 'start' && incoming.get(node.id)?.length) issues.push('Start “' + name + '” cannot have incoming connections.')
    if (node.kind === 'end' && paths.length) issues.push('End “' + name + '” cannot have outgoing connections.')
  }
  const connections = new Set<string>()
  for (const edge of graph.edges) {
    const key = edge.source + ':' + edge.target
    if (!nodes.has(edge.source) || !nodes.has(edge.target)) issues.push('Connection ' + edge.id + ' references a missing step. Remove or reconnect it.')
    if (edge.source === edge.target) issues.push('Connection ' + edge.id + ' loops back to its own step. Remove it.')
    if (connections.has(key)) issues.push('Remove the duplicate connection from ' + (nodes.get(edge.source)?.title || edge.source) + ' to ' + (nodes.get(edge.target)?.title || edge.target) + '.')
    connections.add(key)
  }

  const starts = graph.nodes.filter(node => node.kind === 'start').map(node => node.id)
  if (!starts.length) issues.push('Add a Start step.')
  const seen = reachable(starts, outgoing)
  const disconnected = graph.nodes.filter(node => !seen.has(node.id)).map(node => node.id)
  for (const id of disconnected) {
    const node = nodes.get(id)
    issues.push((node?.kind === 'task' && !incoming.get(id)?.length && !outgoing.get(id)?.length ? 'Orphan task' : 'Unreachable step')
      + ' “' + (node?.title || id) + '”. Connect it to a path from Start.')
  }

  const indegree = new Map([...incoming].map(([id, edges]) => [id, edges.length]))
  const order = [...indegree].filter(([, count]) => count === 0).map(([id]) => id)
  const paths = new Map<string, string[]>()
  let longest: string[] = []
  for (const id of order) {
    const path = paths.get(id) ?? [id]
    if (path.length > longest.length) longest = path
    for (const { target } of outgoing.get(id) ?? []) {
      if ((paths.get(target)?.length ?? 0) < path.length + 1) paths.set(target, [...path, target])
      const count = (indegree.get(target) ?? 0) - 1
      indegree.set(target, count)
      if (count === 0) order.push(target)
    }
  }
  const cyclic = order.length !== nodes.size
  if (cyclic) issues.push('The workflow contains a directed cycle. Remove a connection in the loop before generating tickets.')
  return { nodes, incoming, outgoing, issues, disconnected, order: cyclic ? [] : order, longest: cyclic ? [] : longest, cyclic }
}

function predecessors(id: string, analysis: ReturnType<typeof analyzeGraph>) {
  const path: { id: string; conditional: boolean }[] = [{ id, conditional: false }]
  const visited = new Set<string>()
  const required = new Set<string>()
  const conditional = new Set<string>()
  for (const step of path) {
    for (const edge of analysis.incoming.get(step.id) ?? []) {
      const node = analysis.nodes.get(edge.source)
      if (!node) continue
      const alternative = step.conditional || node.kind === 'decision'
      const key = edge.source + ':' + alternative
      if (visited.has(key)) continue
      visited.add(key)
      if (node.kind === 'task') {
        if (alternative) conditional.add(node.id)
        else required.add(node.id)
      } else path.push({ id: node.id, conditional: alternative })
    }
  }
  return { required, conditional }
}

export function generateTickets(analysis: ReturnType<typeof analyzeGraph>) {
  if (analysis.issues.length) return []
  const conditionalNodes = reachable(
    [...analysis.nodes.values()].filter(node => node.kind === 'decision').flatMap(node =>
      (analysis.outgoing.get(node.id) ?? []).map(edge => edge.target)),
    analysis.outgoing,
  )
  return analysis.order.flatMap(id => {
    const node = analysis.nodes.get(id)
    if (node?.kind !== 'task') return []
    const { required, conditional } = predecessors(id, analysis)
    // A predecessor originating in an alternative remains a candidate after paths rejoin.
    for (const id of required) {
      if (conditionalNodes.has(id)) { required.delete(id); conditional.add(id) }
    }
    for (const id of required) conditional.delete(id)
    const branchReview = conditionalNodes.has(id) || conditional.size > 0
    const draft: ReviewTicket = {
      nodeId: id, title: node.title.trim(), description: node.description, priority: node.priority,
      dueDate: node.dueDate, acceptance: node.acceptance, estimate: node.estimate, selected: !branchReview,
    }
    return [{
      draft, dependencies: analysis.order.filter(id => required.has(id)),
      alternatives: analysis.order.filter(id => conditional.has(id)),
      branchReview,
    }]
  })
}

export function analyzeImpact(id: string, analysis: ReturnType<typeof analyzeGraph>) {
  if (analysis.issues.length || analysis.nodes.get(id)?.kind !== 'task') return undefined
  const ticket = generateTickets(analysis).find(ticket => ticket.draft.nodeId === id)
  const downstream = reachable([id], analysis.outgoing)
  downstream.delete(id)
  return {
    dependencies: [...(ticket?.dependencies ?? []), ...(ticket?.alternatives ?? [])],
    dependents: analysis.order.filter(id => downstream.has(id) && analysis.nodes.get(id)?.kind === 'task'),
  }
}

export function taskInput(ticket: ReviewTicket) {
  return createTaskSchema.safeParse({
    title: ticket.title, description: ticket.description || null, priority: ticket.priority,
    dueDate: ticket.dueDate || null, status: 'todo',
  })
}
