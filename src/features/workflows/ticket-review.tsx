import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { taskDetailsPath } from '@/features/tasks/data/task-actions'
import { canCreate } from './create-tickets'
import { taskInput, type generateTickets } from './graph'
import type { ReviewTicket } from './model'
import type { CreationLedger } from './storage'
import { TicketFields } from './workflow-properties'

type Generated = ReturnType<typeof generateTickets>

export function TicketReview({ tickets, generated, ledger, nameOf, busy, creationEnabled, update, onConfirm, onCancel, branchReviewed, setBranchReviewed }: {
  tickets: ReviewTicket[]
  generated: Generated
  ledger: CreationLedger
  nameOf: (id: string) => string
  busy: boolean
  creationEnabled: boolean
  update: (id: string, fields: Partial<ReviewTicket>) => void
  onConfirm: (count: number) => void
  onCancel: () => void
  branchReviewed: boolean
  setBranchReviewed: (checked: boolean) => void
}) {
  const byId = new Map(generated.map(ticket => [ticket.draft.nodeId, ticket]))
  const selected = tickets.filter(ticket => ticket.selected && canCreate(ledger[ticket.nodeId]))
  const alternatives = selected.some(ticket => byId.get(ticket.nodeId)?.branchReview)
  const valid = selected.every(ticket => taskInput(ticket).success)

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="ticket-review" aria-busy={busy}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 id="ticket-review" className="text-xl font-semibold">Ticket review</h2>
          <p className="text-sm text-muted-foreground">{selected.length} of {tickets.length} drafts selected for creation.</p></div>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Close review</Button>
      </header>
      <p className="text-sm text-muted-foreground">Only title, description, priority and due date go to Tasks. Acceptance criteria, estimates and dependency references stay in this browser’s plan.</p>
      {alternatives && <label className="flex items-start gap-2 rounded-lg border border-primary/40 bg-accent p-3 text-sm text-accent-foreground">
        <input type="checkbox" className="mt-1 accent-primary" disabled={busy} checked={branchReviewed} onChange={e => setBranchReviewed(e.target.checked)} />
        I reviewed the alternatives and selected only the tickets I want to create.
      </label>}
      {tickets.map(ticket => {
        const source = byId.get(ticket.nodeId)
        const entry = ledger[ticket.nodeId]
        const blocked = !canCreate(entry)
        const dependencyLabels = source?.dependencies.map(nameOf).join(', ')
        const alternativeLabels = source?.alternatives.map(nameOf).join(', ')
        const unselected = source?.dependencies.filter(id =>
          ledger[id]?.status !== 'created' && !tickets.some(ticket => ticket.nodeId === id && ticket.selected && canCreate(ledger[id])),
        )
        return (
          <details key={ticket.nodeId} className="rounded-lg border p-3">
            <summary className="control-focus cursor-pointer font-medium wrap-anywhere">
              {ticket.title || 'Untitled ticket'}{entry ? ' · ' + (entry.status === 'pending' ? 'Awaiting confirmation' : entry.status) : ''}
            </summary>
            <div className="mt-3 space-y-3">
              <label className="flex gap-2 text-sm">
                <input type="checkbox" className="accent-primary" disabled={busy || blocked} checked={ticket.selected && !blocked}
                  onChange={e => update(ticket.nodeId, { selected: e.target.checked })} />
                Include {ticket.title || 'untitled ticket'}
              </label>
              <p className="text-sm text-muted-foreground">Proposed from the actionable Task step “{nameOf(ticket.nodeId)}” ({ticket.nodeId}).</p>
              {dependencyLabels && <p className="text-sm">Predecessors: {dependencyLabels}</p>}
              {Boolean(unselected?.length) && <p className="text-sm text-destructive">Predecessors outside this batch: {unselected?.map(nameOf).join(', ')}.</p>}
              {source?.branchReview && <p className="text-sm">Review the decision paths before finalizing this ticket.{alternativeLabels ? ' Candidate predecessors: ' + alternativeLabels + '.' : ''}</p>}
              {entry?.status === 'created' ? <Link className="control-focus text-sm text-primary underline" to={taskDetailsPath(entry.taskId)}>Open created task</Link>
                : entry && <p role="status" className="text-sm">{entry.message}</p>}
              {!taskInput(ticket).success && <p className="text-sm text-destructive">Enter a title of at least 3 characters and a valid due date.</p>}
              <TicketFields value={ticket} disabled={busy || blocked} update={fields => update(ticket.nodeId, fields)} />
            </div>
          </details>
        )
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={!creationEnabled || !selected.length || !valid || busy || (alternatives && !branchReviewed)}
          onClick={() => onConfirm(selected.length)}>
          {busy ? 'Creating tickets…' : 'Create selected tasks'}
        </Button>
        {!creationEnabled && <p className="text-sm text-muted-foreground">Task creation is disabled in this environment. Use an isolated database to enable it.</p>}
      </div>
    </section>
  )
}
