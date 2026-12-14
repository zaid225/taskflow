// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import type { CreateTask } from '../../../shared/schemas/tasks'
import { TaskApiError } from '@/features/tasks/api/task-api'
import { createTickets } from './create-tickets'
import { makeNode, type ReviewTicket } from './model'
import { creationKey, parseWorkflowImport, readDraft, readLedger, saveDraft, workflowKey } from './storage'

const id = '10000000-0000-4000-8000-000000000001'
function ticket(nodeId: string): ReviewTicket {
  return {
    nodeId, selected: true, title: 'Build ' + nodeId, description: 'Implementation',
    dueDate: '2026-11-25', priority: 'high', acceptance: 'Works as expected', estimate: '2 hours',
  }
}

beforeEach(() => localStorage.clear())

it('round-trips a versioned draft and isolates accounts and creation history', () => {
  const node = { ...makeNode('task', { x: 0, y: 0 }), id: 'a' }
  const draft = { graph: { version: 1 as const, nodes: [node], edges: [] }, review: [ticket('a')] }
  saveDraft(localStorage, 'alice', draft)
  expect(readDraft(localStorage, 'alice')).toEqual(draft)
  expect(readDraft(localStorage, 'bob')).toBeUndefined()
  expect(parseWorkflowImport(JSON.stringify(draft))).toEqual(draft)
  expect(() => parseWorkflowImport(JSON.stringify({ ...draft, review: [ticket('other')] }))).toThrow('invalid ticket references')
  expect(() => parseWorkflowImport(JSON.stringify({ version: 1, nodes: [node, node], edges: [] }))).toThrow('duplicate IDs')
  localStorage.setItem(workflowKey('bob'), '{bad json')
  expect(() => readDraft(localStorage, 'bob')).toThrow('not valid JSON')
  expect(readLedger(localStorage, 'bob')).toEqual({})
})

it('reports partial outcomes, retries only definite failures, and keeps planning metadata local', async () => {
  const create = vi.fn(async (input: CreateTask) => {
    if (input.title === 'Build rejected') throw new TaskApiError(422, 'Check ticket')
    if (input.title === 'Build unknown') throw new Error('lost response')
    return { id }
  })
  const report = vi.fn()
  const tickets = ['created', 'rejected', 'unknown', 'unchecked'].map(ticket)
  tickets[3].selected = false
  await createTickets({ storage: localStorage, userId: 'alice', tickets, create, report })
  expect(create).toHaveBeenCalledTimes(3)
  expect(create.mock.calls[0][0]).toEqual({
    title: 'Build created', description: 'Implementation', priority: 'high', dueDate: '2026-11-25', status: 'todo',
  })
  expect(readLedger(localStorage, 'alice')).toMatchObject({
    created: { status: 'created', taskId: id },
    rejected: { status: 'failed', message: 'Check ticket' },
    unknown: { status: 'uncertain' },
  })
  expect(readLedger(localStorage, 'bob')).toEqual({})
  create.mockClear()
  await createTickets({ storage: localStorage, userId: 'alice', tickets, create, report })
  expect(create.mock.calls.map(([input]) => input.title)).toEqual(['Build rejected'])
})

it('reserves before sending, quarantines interrupted requests, and respects concurrency', async () => {
  let active = 0
  let peak = 0
  const report = vi.fn()
  localStorage.setItem(creationKey('alice'), JSON.stringify({
    version: 1, entries: { interrupted: { status: 'pending', title: 'Build interrupted', message: 'Pending' } },
  }))
  const create = vi.fn(async (input: CreateTask) => {
    const nodeId = input.title.replace('Build ', '')
    expect(readLedger(localStorage, 'alice')[nodeId]?.status).toBe('pending')
    active++
    peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 10))
    active--
    return { id }
  })
  await createTickets({ storage: localStorage, userId: 'alice', tickets: ['a', 'b', 'c', 'd', 'interrupted'].map(ticket), create, report })
  expect(peak).toBe(3)
  expect(create).toHaveBeenCalledTimes(4)
  expect(readLedger(localStorage, 'alice').interrupted.status).toBe('pending')
})

it('does not send a task if its local reservation cannot be saved', async () => {
  const create = vi.fn()
  const storage: Storage = {
    length: 0, clear() {}, key() { return null }, getItem() { return null }, removeItem() {},
    setItem() { throw Error('Storage full') },
  }
  const report = vi.fn()
  await createTickets({ storage, userId: 'alice', tickets: [ticket('a'), ticket('b')], create, report })
  expect(create).not.toHaveBeenCalled()
  expect(report).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('paused'))
})
