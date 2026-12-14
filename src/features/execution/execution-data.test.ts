import { describe, expect, it } from 'vitest'
import type { Task } from '../../../shared/schemas/tasks'
import { analyzeGraph } from '@/features/workflows/graph'
import { makeNode, type PlanGraph } from '@/features/workflows/model'
import type { CreationLedger } from '@/features/workflows/storage'
import { addDays, completedBranches, dueGroup, nextTasks, taskOverview, workflowExecution } from './execution-data'

const task = (id: string, fields: Partial<Task> = {}): Task => ({
  id, title: id, description: null, status: 'todo', priority: 'medium', dueDate: null, position: 0,
  createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z', completedAt: null, ...fields,
})

function graph(kinds: PlanGraph['nodes'][number]['kind'][], links: [number, number, string?][]) {
  const nodes = kinds.map((kind, index) => makeNode(kind, { x: index * 100, y: 0 }, 'Step ' + index))
  const edges = links.map(([from, to, label]) => ({ id: crypto.randomUUID(), source: nodes[from].id, target: nodes[to].id, label: label ?? '' }))
  return { version: 1 as const, nodes, edges }
}

function ledger(plan: PlanGraph, rows: [number, string][]): CreationLedger {
  return Object.fromEntries(rows.map(([index, taskId]) => [plan.nodes[index].id, { status: 'created', taskId, title: 'Ticket' }]))
}

describe('execution signals', () => {
  it('counts genuine records, excludes completed from overdue, and sorts unblocked next work', () => {
    const rows = [task('a', { priority: 'high', dueDate: '2026-11-20' }), task('b', { status: 'in_progress', dueDate: '2026-11-23' }),
      task('c', { priority: 'high', status: 'done', dueDate: '2026-11-20' }), task('d', { priority: 'high' }), task('e')]
    expect(taskOverview(rows, '2026-11-23')).toEqual({ total: 5, inProgress: 1, completed: 1, overdue: 1, high: 3 })
    expect(taskOverview([], '2026-11-23')).toEqual({ total: 0, inProgress: 0, completed: 0, overdue: 0, high: 0 })
    expect(nextTasks(rows, new Set(['a'])).map(row => row.id)).toEqual(['d', 'b', 'e'])
  })

  it('finds incomplete owned predecessors, keeps unavailable tickets distinct, and recalculates readiness', () => {
    const plan = graph(['start', 'task', 'task', 'task', 'end'], [[0, 1], [1, 2], [2, 3], [3, 4]])
    const links = ledger(plan, [[1, 'one'], [2, 'two'], [3, 'missing']])
    const result = workflowExecution(plan, links, [task('one'), task('two')])
    expect(result.get(plan.nodes[2].id)).toMatchObject({ state: 'Potentially blocked', blockers: [plan.nodes[1].id] })
    expect(result.get(plan.nodes[3].id)).toMatchObject({ state: 'Unavailable', task: undefined })
    expect(workflowExecution(plan, links, [task('two')]).get(plan.nodes[2].id)?.state).toBe('Review dependencies')
    expect(workflowExecution(plan, links, [task('one', { status: 'done' }), task('two')]).get(plan.nodes[2].id)?.state).toBe('Potentially ready')
  })

  it('keeps conditional alternatives advisory and reports completed exclusive branch work only', () => {
    const plan = graph(['start', 'decision', 'task', 'task', 'task', 'end'], [[0, 1], [1, 2, 'Yes'], [1, 3, 'No'], [2, 4], [3, 4], [4, 5]])
    const result = workflowExecution(plan, ledger(plan, [[2, 'yes'], [3, 'no'], [4, 'next']]),
      [task('yes', { status: 'done' }), task('no'), task('next')])
    expect(result.get(plan.nodes[4].id)).toMatchObject({ state: 'Review dependencies', blockers: [] })
    expect(completedBranches(analyzeGraph(plan), result).map(branch => branch.label)).toEqual(['Yes'])
  })

  it('groups calendar dates without UTC-offset or DST drift', () => {
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect([null, '2026-03-07', '2026-03-08', '2026-03-15', '2026-03-16'].map(date => dueGroup(date, '2026-03-08')))
      .toEqual(['No due date', 'Overdue', 'Today', 'Next 7 days', 'Later'])
  })
})
