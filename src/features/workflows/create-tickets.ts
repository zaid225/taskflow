import { taskIdSchema, type CreateTask } from '../../../shared/schemas/tasks'
import { TaskApiError } from '@/features/tasks/api/task-api'
import { taskInput } from './graph'
import type { ReviewTicket } from './model'
import { readLedger, writeLedger, type CreationEntry, type CreationLedger } from './storage'

export function canCreate(entry?: CreationEntry) {
  return !entry || entry.status === 'failed'
}

const rejectedStatuses = new Set([400, 401, 403, 404, 413, 415, 422, 429])

export async function createTickets({
  storage, userId, tickets, create, report, signal,
}: {
  storage: Storage
  userId: string
  tickets: ReviewTicket[]
  create: (input: CreateTask) => Promise<{ id: string }>
  report: (entries: CreationLedger, warning?: string) => void
  signal?: AbortSignal
}) {
  const ledger = readLedger(storage, userId)
  const queue = [...new Map(tickets.filter(ticket => ticket.selected && canCreate(ledger[ticket.nodeId]))
    .map(ticket => [ticket.nodeId, ticket])).values()]
  let storageFailed = false

  function record(id: string, entry: CreationEntry) {
    ledger[id] = entry
    try {
      writeLedger(storage, userId, ledger)
      report({ ...ledger })
      return true
    } catch {
      storageFailed = true
      report({ ...ledger }, 'Creation tracking could not be saved. Further requests are paused. Check Tasks before retrying.')
      return false
    }
  }

  async function processQueue() {
    while (queue.length && !signal?.aborted && !storageFailed) {
      const ticket = queue.shift()!
      const parsed = taskInput(ticket)
      if (!parsed.success) {
        record(ticket.nodeId, { status: 'failed', title: ticket.title, message: 'Correct the ticket fields before trying again.' })
        continue
      }
      if (!record(ticket.nodeId, { status: 'pending', title: parsed.data.title,
        message: 'Waiting for confirmation. Check Tasks before retrying if the request was interrupted.' })) return
      try {
        const task = await create(parsed.data)
        record(ticket.nodeId, { status: 'created', title: parsed.data.title, taskId: taskIdSchema.parse(task.id) })
      } catch (error) {
        const rejected = error instanceof TaskApiError && rejectedStatuses.has(error.status)
        record(ticket.nodeId, { status: rejected ? 'failed' : 'uncertain', title: parsed.data.title,
          message: rejected ? error.message : 'The result is unknown. Check Tasks before sending this ticket again.' })
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, processQueue))
  return ledger
}
