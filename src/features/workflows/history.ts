import { maxEdges, type PlanGraph } from './model'

export type GraphHistory = { past: PlanGraph[]; current: PlanGraph; future: PlanGraph[] }
export type HistoryAction = 'undo' | 'redo' | ((graph: PlanGraph) => PlanGraph)

export function graphHistory(state: GraphHistory, action: HistoryAction): GraphHistory {
  if (action === 'undo') {
    const previous = state.past.at(-1)
    return previous ? { past: state.past.slice(0, -1), current: previous, future: [state.current, ...state.future] } : state
  }
  if (action === 'redo') {
    const next = state.future[0]
    return next ? { past: [...state.past, state.current], current: next, future: state.future.slice(1) } : state
  }
  const next = action(state.current)
  return next === state.current ? state : { past: [...state.past.slice(-39), state.current], current: next, future: [] }
}

export function removeItem(graph: PlanGraph, selection: { kind: 'node' | 'edge'; id: string }) {
  return {
    ...graph,
    nodes: selection.kind === 'edge' ? graph.nodes : graph.nodes.filter(node => node.id !== selection.id)
      .map(node => node.phaseId === selection.id ? { ...node, phaseId: undefined } : node),
    edges: graph.edges.filter(edge => selection.kind === 'edge'
      ? edge.id !== selection.id : edge.source !== selection.id && edge.target !== selection.id),
  }
}

export function addConnection(graph: PlanGraph, source: string, target: string) {
  if (graph.edges.length >= maxEdges || !source || !target || source === target || graph.edges.some(edge => edge.source === source && edge.target === target)
    || !graph.nodes.some(node => node.id === source) || !graph.nodes.some(node => node.id === target)) return graph
  return { ...graph, edges: [...graph.edges, { id: crypto.randomUUID(), source, target, label: '' }] }
}
