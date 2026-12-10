import type { Task } from '../../../shared/schemas/tasks'
import { dateFromKey } from '@/features/tasks/data/calendar-dates'
import { analyzeGraph, generateTickets } from '@/features/workflows/graph'
import type { PlanGraph } from '@/features/workflows/model'
import type { CreationLedger } from '@/features/workflows/storage'

export function addDays(day: string, amount: number) {
  const date = dateFromKey(day)
  date.setUTCDate(date.getUTCDate() + amount)
  return date.toISOString().slice(0, 10)
}

export function dueGroup(dueDate: string | null, day: string) {
  if (!dueDate) return 'No due date'
  if (dueDate < day) return 'Overdue'
  if (dueDate === day) return 'Today'
  return dueDate <= addDays(day, 7) ? 'Next 7 days' : 'Later'
}

export function taskOverview(tasks: readonly Task[], day: string) {
  return {
    total: tasks.length,
    inProgress: tasks.filter(task => task.status === 'in_progress').length,
    completed: tasks.filter(task => task.status === 'done').length,
    overdue: tasks.filter(task => task.status !== 'done' && task.dueDate && task.dueDate < day).length,
    high: tasks.filter(task => task.priority === 'high').length,
  }
}

export function workflowExecution(graph: PlanGraph, ledger: CreationLedger, tasks: readonly Task[]) {
  const owned = new Map(tasks.map(task => [task.id, task]))
  const tickets = new Map(generateTickets(analyzeGraph(graph)).map(ticket => [ticket.draft.nodeId, ticket]))
  const linked = new Map(graph.nodes.filter(node => node.kind === 'task').flatMap(node => {
    const entry = ledger[node.id]
    return entry?.status === 'created' ? [[node.id, owned.get(entry.taskId)] as const] : []
  }))
  return new Map([...linked].map(([nodeId, task]) => {
    const ticket = tickets.get(nodeId)
    const predecessors = ticket?.dependencies ?? []
    const blockers = predecessors.filter(id => {
      const predecessor = linked.get(id)
      return predecessor && predecessor.status !== 'done'
    })
    const needsReview = !ticket || ticket.branchReview || predecessors.some(id => !linked.get(id))
    const state = !task ? 'Unavailable' : task.status === 'done' ? 'Completed'
      : blockers.length ? 'Potentially blocked' : needsReview ? 'Review dependencies' : 'Potentially ready'
    return [nodeId, { task, state, blockers, needsReview }] as const
  }))
}

export type WorkflowExecution = ReturnType<typeof workflowExecution>
export type LinkedExecution = NonNullable<ReturnType<WorkflowExecution['get']>>

export function completedBranches(analysis: ReturnType<typeof analyzeGraph>, execution: WorkflowExecution) {
  if (analysis.issues.length) return []
  return [...analysis.nodes.values()].filter(node => node.kind === 'decision').flatMap(decision => {
    const outgoing = analysis.outgoing.get(decision.id) ?? []
    const branches = outgoing.map(edge => {
      const visited = new Set<string>()
      const pending = [edge.target]
      for (let id = pending.pop(); id; id = pending.pop()) {
        if (visited.has(id)) continue
        visited.add(id)
        for (const next of analysis.outgoing.get(id) ?? []) pending.push(next.target)
      }
      return { edge, visited }
    })
    return branches.flatMap(({ edge, visited }) => {
      const exclusiveTasks = [...visited].filter(id => analysis.nodes.get(id)?.kind === 'task'
        && !branches.some(branch => branch.edge !== edge && branch.visited.has(id)))
      return exclusiveTasks.length && exclusiveTasks.every(id => execution.get(id)?.task?.status === 'done')
        ? [{ decision: decision.id, edge: edge.id, label: edge.label }] : []
    })
  })
}

const priorities = { high: 0, medium: 1, low: 2 }

export function nextTasks(tasks: readonly Task[], blocked: ReadonlySet<string>) {
  return tasks.filter(task => task.status !== 'done' && !blocked.has(task.id))
    .sort((a, b) => priorities[a.priority] - priorities[b.priority]
      || (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31')
      || a.id.localeCompare(b.id))
}
