import {
  Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow,
  type Edge, type Node, type NodeChange, type NodeProps,
} from '@xyflow/react'
import { CheckSquare, Diamond, Flag, Folder, Play, ShieldCheck, Square } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { PriorityBadge, StatusBadge, TaskDueDate } from '@/features/tasks/components/task-badges'
import type { LinkedExecution, WorkflowExecution } from '@/features/execution/execution-data'
import { nodeLabels, type PlanGraph, type PlanNode } from './model'
import '@xyflow/react/dist/style.css'
import './workflow-canvas.css'

export type Selection = { kind: 'node' | 'edge'; id: string }
type CanvasNode = Node<{
  step: PlanNode
  phase?: string
  highlight?: 'dependency' | 'dependent'
  execution?: { state: LinkedExecution; open: (id: string) => void }
}, 'step'>

const icons = { start: Play, task: CheckSquare, decision: Diamond, approval: ShieldCheck, milestone: Flag, phase: Folder, end: Square }

function Step({ data, selected }: NodeProps<CanvasNode>) {
  const { step, highlight } = data
  const Icon = icons[step.kind]
  return (
    <div className={`w-48 rounded-xl border bg-card p-3 text-card-foreground shadow-sm ${selected ? 'border-primary ring-2 ring-ring/45' : highlight === 'dependency' ? 'border-primary' : highlight === 'dependent' ? 'border-primary border-dashed' : 'border-border'}`}>
      {step.kind !== 'start' && <Handle type="target" position={Position.Left} />}
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="rounded-md bg-accent p-1.5 text-accent-foreground"><Icon aria-hidden="true" className="size-3.5" /></span>
        {nodeLabels[step.kind]}
      </div>
      <p className="mt-2 line-clamp-2 text-sm font-semibold">{step.title || 'Untitled'}</p>
      <p className="mt-1 text-xs capitalize text-muted-foreground">{highlight ?? (step.kind === 'task' ? step.priority + ' priority' : '')}</p>
      {data.phase && <p className="mt-1 truncate text-xs text-muted-foreground" title={data.phase}>{data.phase}</p>}
      {data.execution && <div className="mt-2 space-y-2 border-t pt-2">
        <p className="text-xs font-medium">{data.execution.state.state}</p>
        {data.execution.state.task && <>
          <div className="flex flex-wrap gap-1"><StatusBadge status={data.execution.state.task.status} /><PriorityBadge priority={data.execution.state.task.priority} /></div>
          <TaskDueDate date={data.execution.state.task.dueDate} />
          <Button variant="outline" size="sm" className="nodrag nopan w-full" onClick={event => {
            event.stopPropagation()
            const task = data.execution?.state.task
            if (task) data.execution?.open(task.id)
          }}>Open task</Button>
        </>}
      </div>}
      {step.kind !== 'end' && <Handle type="source" position={Position.Right} />}
    </div>
  )
}
const nodeTypes = { step: Step }

export function WorkflowCanvas({ graph, selected, select, connect, move, impact, execution, openTask, readOnly = false }: {
  graph: PlanGraph
  selected?: Selection
  select: (item?: Selection) => void
  connect: (source: string, target: string) => void
  move: (positions: Record<string, PlanNode['position']>) => void
  readOnly?: boolean
  execution?: WorkflowExecution
  openTask?: (id: string) => void
  impact?: { dependencies: string[]; dependents: string[] }
}) {
  const flowId = useId().replace(/[^a-zA-Z0-9-]/g, '')
  const [measurements, setMeasurements] = useState<Record<string, CanvasNode['measured']>>({})
  const [dragPositions, setDragPositions] = useState<Record<string, PlanNode['position']>>({})
  const phases = new Map(graph.nodes.filter(node => node.kind === 'phase').map(node => [node.id, node.title]))
  function overlay(id: string) {
    const state = execution?.get(id)
    return state && openTask ? { execution: { state, open: openTask } } : {}
  }
  const nodes: CanvasNode[] = graph.nodes.map(step => ({
    id: step.id, type: 'step', measured: measurements[step.id], position: dragPositions[step.id] ?? step.position, selected: selected?.kind === 'node' && selected.id === step.id,
    data: { step, ...overlay(step.id), phase: step.phaseId ? phases.get(step.phaseId) : undefined, highlight: impact?.dependencies.includes(step.id) ? 'dependency' : impact?.dependents.includes(step.id) ? 'dependent' : undefined },
    ariaLabel: nodeLabels[step.kind] + ': ' + (step.title || 'Untitled'),
  }))
  const known = new Set(graph.nodes.map(node => node.id))
  const edges: Edge[] = graph.edges.filter(edge => known.has(edge.source) && known.has(edge.target)).map(edge => ({
    ...edge, label: edge.label || undefined, markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--muted-foreground)' },
    selected: selected?.kind === 'edge' && selected.id === edge.id, labelShowBg: true,
  }))

  function onNodesChange(changes: NodeChange<CanvasNode>[]) {
    const picked = changes.find(change => change.type === 'select' && change.selected)
    if (picked?.type === 'select') select({ kind: 'node', id: picked.id })
    const measured = changes.filter(change => change.type === 'dimensions' && change.dimensions)
    if (measured.length) setMeasurements(previous => {
      const next = { ...previous }
      let changed = false
      for (const change of measured) {
        if (change.type !== 'dimensions' || !change.dimensions) continue
        const current = previous[change.id]
        if (current?.width === change.dimensions.width && current.height === change.dimensions.height) continue
        next[change.id] = change.dimensions
        changed = true
      }
      return changed ? next : previous
    })
    const active: typeof dragPositions = {}
    const ended: typeof dragPositions = {}
    for (const change of changes) {
      if (change.type !== 'position' || !change.position) continue
      const { x, y } = change.position
      const position = { x: Math.max(-100_000, Math.min(100_000, x)), y: Math.max(-100_000, Math.min(100_000, y)) }
      if (change.dragging) active[change.id] = position
      else ended[change.id] = position
    }
    if (Object.keys(active).length || Object.keys(ended).length) {
      setDragPositions(previous => {
        const next = { ...previous, ...active }
        for (const id of Object.keys(ended)) delete next[id]
        return next
      })
    }
    if (!readOnly && Object.keys(ended).length) move(ended)
  }

  return (
    <div className="workflow-canvas min-w-0 overflow-hidden rounded-xl border bg-muted/30" aria-label="Workflow drawing canvas">
      <ReactFlow id={flowId} nodesDraggable={!readOnly} nodesConnectable={!readOnly} nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange}
        onNodeClick={(_event, node) => select({ kind: 'node', id: node.id })}
        onEdgeClick={(_event, edge) => select({ kind: 'edge', id: edge.id })}
        onEdgesChange={changes => {
          const picked = changes.find(change => change.type === 'select' && change.selected)
          if (picked?.type === 'select') select({ kind: 'edge', id: picked.id })
        }}
        onPaneClick={() => select()}
        onConnect={({ source, target }) => connect(source, target)}
        deleteKeyCode={null} multiSelectionKeyCode={null} fitView minZoom={0.12} maxZoom={2}
        proOptions={{ hideAttribution: false }}>
        <Background gap={20} color="var(--border)" />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable className="hidden sm:block!" nodeColor="var(--primary)" />
      </ReactFlow>
    </div>
  )
}
