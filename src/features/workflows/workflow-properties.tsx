import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { TaskSelect, TaskTextarea } from '@/features/tasks/components/task-fields'
import { taskPriorities } from '../../../shared/schemas/tasks'
import { nodeLabels, nodeTypes, type PlanEdge, type PlanNode, type ReviewTicket } from './model'

type Editable = Pick<ReviewTicket, 'title' | 'description' | 'priority' | 'dueDate' | 'acceptance' | 'estimate'>

export function TicketFields({ value, update, planning = true, milestone = false, disabled = false }: {
  value: Editable
  update: (fields: Partial<Editable>) => void
  planning?: boolean
  milestone?: boolean
  disabled?: boolean
}) {
  const id = useId()
  return (
    <fieldset disabled={disabled} className="space-y-3">
      <div className="space-y-1"><Label htmlFor={id + '-title'}>Title</Label>
        <Input id={id + '-title'} value={value.title} maxLength={160} onChange={e => update({ title: e.target.value })} />
      </div>
      <div className="space-y-1"><Label htmlFor={id + '-description'}>Description</Label>
        <TaskTextarea id={id + '-description'} value={value.description} maxLength={10_000} rows={2} onChange={e => update({ description: e.target.value })} />
      </div>
      {milestone && <div className="space-y-1">
        <Label htmlFor={id + '-milestone'}>Milestone date</Label>
        <Input type="date" id={id + '-milestone'} value={value.dueDate} onChange={event => update({ dueDate: event.target.value })} />
      </div>}
      {planning && <>
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0 space-y-1"><Label htmlFor={id + '-priority'}>Priority</Label>
            <TaskSelect id={id + '-priority'} value={value.priority} onChange={e => {
              const priority = taskPriorities.find(priority => priority === e.target.value)
              if (priority) update({ priority })
            }}>{taskPriorities.map(priority => <option key={priority}>{priority}</option>)}</TaskSelect>
          </div>
          <div className="min-w-0 space-y-1"><Label htmlFor={id + '-date'}>Due date</Label>
            <Input type="date" id={id + '-date'} value={value.dueDate} onChange={e => {
              const dueDate = e.target.value
              if (!dueDate || /^\d{4}-\d{2}-\d{2}$/.test(dueDate)) update({ dueDate })
            }} />
          </div>
        </div>
        <div className="space-y-1"><Label htmlFor={id + '-acceptance'}>Acceptance criteria</Label>
          <TaskTextarea id={id + '-acceptance'} value={value.acceptance} rows={2} maxLength={2_000} onChange={e => update({ acceptance: e.target.value })} />
        </div>
        <div className="space-y-1"><Label htmlFor={id + '-estimate'}>Effort estimate</Label>
          <Input id={id + '-estimate'} value={value.estimate} placeholder="e.g. 2 hours" maxLength={80} onChange={e => update({ estimate: e.target.value })} />
        </div>
      </>}
    </fieldset>
  )
}

export function WorkflowProperties({ node, edge, phases, editNode, editEdge }: {
  node?: PlanNode
  edge?: PlanEdge
  phases: PlanNode[]
  editNode: (fields: Partial<PlanNode>) => void
  editEdge: (label: string) => void
}) {
  return (
    <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4" aria-labelledby="workflow-properties">
      <h2 id="workflow-properties" className="font-semibold">Properties</h2>
      {node ? <>
        <div className="space-y-1">
          <Label htmlFor="workflow-kind">Step type</Label>
          <TaskSelect id="workflow-kind" value={node.kind} onChange={e => {
            const kind = nodeTypes.find(kind => kind === e.target.value)
            if (kind) editNode(kind === 'phase' ? { kind, phaseId: undefined } : { kind })
          }}>{nodeTypes.map(kind => <option key={kind} value={kind}>{nodeLabels[kind]}</option>)}</TaskSelect>
        </div>
        {node.kind !== 'phase' && (phases.length > 0 || node.phaseId) && <div className="space-y-1">
          <Label htmlFor="workflow-phase">Group / Phase</Label>
          <TaskSelect id="workflow-phase" value={node.phaseId ?? ''} onChange={e => editNode({ phaseId: e.target.value || undefined })}>
            <option value="">No phase</option>
            {node.phaseId && !phases.some(phase => phase.id === node.phaseId) && <option value={node.phaseId}>Invalid phase</option>}
            {phases.map(phase => <option value={phase.id} key={phase.id}>{phase.title || 'Untitled phase'}</option>)}
          </TaskSelect>
        </div>}
        <TicketFields value={node} update={editNode} milestone={node.kind === 'milestone'} planning={node.kind === 'task' || node.kind === 'approval'} />
        <div className="space-y-1"><Label htmlFor="workflow-notes">Notes</Label>
          <TaskTextarea id="workflow-notes" value={node.notes} maxLength={2_000} rows={2} onChange={e => editNode({ notes: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(['x', 'y'] as const).map(axis => <div className="space-y-1" key={axis}>
            <Label htmlFor={'workflow-pos-' + axis}>{axis.toUpperCase()} position</Label>
            <Input id={'workflow-pos-' + axis} type="number" min={-100_000} max={100_000} value={Math.round(node.position[axis])} onChange={e => {
              const value = e.target.valueAsNumber
              if (Number.isFinite(value) && Math.abs(value) <= 100_000) editNode({ position: { ...node.position, [axis]: value } })
            }} />
          </div>)}
        </div>
      </> : edge ? <div className="space-y-1">
        <Label htmlFor="workflow-edge-label">Connection label</Label>
        <Input id="workflow-edge-label" placeholder="e.g. Yes" value={edge.label} maxLength={80} onChange={e => editEdge(e.target.value)} />
        <p className="text-xs text-muted-foreground">Decision labels describe alternatives for planning review.</p>
      </div> : <p className="text-sm text-muted-foreground">Select a step or connection to edit it.</p>}
    </section>
  )
}
