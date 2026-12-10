import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskTextarea } from '@/features/tasks/components/task-fields'
import { analyzeGraph, generateTickets } from '../../../../shared/workflows/graph'
import { refineNode, resolveProposal, type PlanningProposal } from '../../../../shared/workflows/ai-planning'
import type { PlanGraph, PlanNode } from '../model'
import { WorkflowCanvas } from '../workflow-canvas'
import { TicketFields } from '../workflow-properties'

export type ApplyMode = 'replace' | 'merge' | 'refine'

export function ProposalReview({ proposal, base, stale, busy, refresh, approve, discard }: {
  proposal: PlanningProposal
  base: PlanGraph
  stale: boolean
  busy: boolean
  refresh: (proposal: PlanningProposal) => void
  approve: (operation: ApplyMode) => void
  discard: () => void
}) {
  const [edit, setEdit] = useState(false)
  const operation = proposal.action === 'generate' ? 'replace' : 'refine'
  const primary = resolveProposal(base, proposal, operation)
  const merge = proposal.action === 'generate' && base.nodes.length > 0 ? resolveProposal(base, proposal, 'merge') : undefined
  const analysis = primary.graph ? analyzeGraph(primary.graph) : undefined
  const ticketDrafts = analysis ? generateTickets(analysis) : []
  const names = new Map(primary.graph?.nodes.map(node => [node.id, node.title]))
  const summary = [
    ['Goals', proposal.goals], ['Assumptions', proposal.assumptions], ['Open questions', proposal.questions],
    ['Suggested risks', proposal.risks], ['Planning explanations', proposal.explanations],
  ] as const

  function updateNode(id: string, fields: Partial<PlanNode>) {
    refresh({ ...proposal, graph: { ...proposal.graph, nodes: proposal.graph.nodes.map(node => node.id === id ? { ...node, ...fields } : node) } })
  }

  return (
    <section aria-label="Review proposal" className="min-w-0 space-y-4 rounded-xl border bg-card p-4 wrap-anywhere">
      <header className="space-y-2">
        <p className="text-sm text-muted-foreground">{proposal.provider === 'example' ? 'Deterministic example' : 'AI proposal · ' + proposal.model}</p>
        <h3 className="text-lg font-semibold">{proposal.title}</h3>
        <p className="text-sm">{proposal.summary}</p>
        <p className="text-sm text-muted-foreground">{proposal.graph.nodes.length} proposed steps · {proposal.graph.edges.length} proposed connections · {proposal.graph.nodes.filter(node =>
          node.kind === 'task' && !proposal.scope.includes(node.id)).length} new Task steps</p>
      </header>
      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        {summary.filter(([, entries]) => entries.length).map(([label, entries]) => <section key={label} className="rounded-lg border p-3">
          <h4 className="font-medium">{label}</h4>
          <ul className="list-disc space-y-1 pl-5 text-sm">{entries.map((entry, i) => <li key={i}>{entry}</li>)}</ul>
        </section>)}
      </div>
      <section aria-label="Deterministic graph checks" className="space-y-2 text-sm">
        <h4 className="font-medium">Deterministic graph checks</h4>
        {stale && <p role="alert">The source canvas changed. Generate a new refinement before applying.</p>}
        {primary.issues.length ? <ul className="list-disc pl-5 text-destructive">{primary.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>
          : <p>Graph is valid. Longest path: {analysis?.longest.length ?? 0} steps. Disconnected steps: {analysis?.disconnected.length ?? 0}.</p>}
        {merge?.issues.length ? <p className="text-destructive">Merge blocked. {merge.issues[0]}</p> : null}
        {ticketDrafts.some(ticket => ticket.branchReview) && <p>Review conditional alternatives during ticket review. No branch is selected here.</p>}
        <ul className="list-disc pl-5">
          {ticketDrafts.filter(ticket => ticket.dependencies.length || ticket.alternatives.length).map(({ draft, dependencies, alternatives }) => (
            <li key={draft.nodeId}>
              {draft.title}{dependencies.length ? ' follows ' + dependencies.map(id => names.get(id) ?? id).join(', ') : ''}
              {alternatives.length ? ' (conditional predecessors: ' + alternatives.map(id => names.get(id) ?? id).join(', ') + ')' : ''}
            </li>
          ))}
        </ul>
      </section>
      {primary.graph && <WorkflowCanvas key={proposal.id} graph={primary.graph} select={() => {}} connect={() => {}} move={() => {}} readOnly />}
      {proposal.graph.nodes.length > 0 && <div className="space-y-2">
        {proposal.graph.nodes.map(node => {
          const original = proposal.scope.includes(node.id) ? base.nodes.find(step => step.id === node.id) : undefined
          const proposed = original ? refineNode(original, node, proposal.action) : node
          return <details key={node.id} className="rounded-lg border p-3">
            <summary className="control-focus cursor-pointer font-medium">{node.title}</summary>
            {original && <div className="mt-2 grid gap-2 text-sm md:grid-cols-2">
              <div><p className="font-medium">Original</p><p>{original.title}</p><p>{original.description}</p><p>{original.acceptance}</p></div>
              <div><p className="font-medium">Proposed</p><p>{proposed.title}</p><p>{proposed.description}</p><p>{proposed.acceptance}</p></div>
            </div>}
            {edit ? <div className="mt-2">
              {!original ? <TicketFields value={node} update={fields => updateNode(node.id, fields)} disabled={busy} />
                : proposal.action === 'acceptance' || proposal.action === 'tests'
                  ? <label className="block space-y-1 text-sm">Acceptance criteria
                    <TaskTextarea value={node.acceptance} disabled={busy} maxLength={2000} onChange={event => updateNode(node.id, { acceptance: event.target.value })} /></label>
                  : <TicketFields value={node} update={fields => updateNode(node.id, fields)} planning={false} disabled={busy} />}
            </div> : !original && <div className="mt-2 space-y-1 text-sm">
              <p>{node.description || 'No description'}</p><p>Priority: {node.priority}</p>
              {node.acceptance && <p>Acceptance criteria: {node.acceptance}</p>}
            </div>}
          </details>
        })}
      </div>}
      {edit && proposal.graph.edges.map(edge => <label key={edge.id} className="block space-y-1 text-sm">Connection label · {names.get(edge.source) ?? edge.source} → {names.get(edge.target) ?? edge.target}
        <Input value={edge.label} maxLength={80} disabled={busy} onChange={event => refresh({
          ...proposal, graph: { ...proposal.graph, edges: proposal.graph.edges.map(item => item.id === edge.id ? { ...item, label: event.target.value } : item) },
        })} />
      </label>)}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy || stale || !primary.graph} onClick={() => approve(operation)}>
          {proposal.action !== 'generate' ? 'Apply refinement' : base.nodes.length ? 'Replace Canvas' : 'Apply to Canvas'}
        </Button>
        {merge && <Button type="button" variant="outline" disabled={busy || !merge.graph} onClick={() => approve('merge')}>Merge into Canvas</Button>}
        <Button type="button" variant="outline" disabled={busy || !proposal.graph.nodes.length && !proposal.graph.edges.length}
          aria-pressed={edit} onClick={() => setEdit(!edit)}>{edit ? 'Done editing' : 'Edit Proposal'}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={discard}>Discard</Button>
      </div>
    </section>
  )
}
