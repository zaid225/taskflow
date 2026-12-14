import { useMemo, useState } from 'react'
import { ArrowRight, CornerUpLeft, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { analyzeGraph } from './graph'
import { nodeLabels, type PlanGraph } from './model'
import { WorkflowCanvas } from './workflow-canvas'

export function BranchRehearsal({ graph }: { graph: PlanGraph }) {
  const analysis = useMemo(() => analyzeGraph(graph), [graph])
  const starts = graph.nodes.filter(node => node.kind === 'start')
  const [trail, setTrail] = useState<string[]>(() => starts.length === 1 ? [starts[0].id] : [])
  const stage = analysis.nodes.get(trail.at(-1) ?? '')
  const choices = stage ? analysis.outgoing.get(stage.id) ?? [] : []
  if (analysis.issues.length) return <section className="rounded-xl border p-4">
    <h2 className="font-semibold">Update the workflow before rehearsal</h2>
    <ul className="list-disc pl-5 text-sm">{analysis.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
  </section>
  return <section aria-label="Branch rehearsal" className="space-y-4">
    <div className="space-y-4 rounded-xl border bg-card p-5">
      <div aria-live="polite" className="space-y-1">
        <p className="text-sm font-medium text-primary">{stage ? nodeLabels[stage.kind] : 'Start points'}</p>
        <h2 className="text-2xl font-semibold wrap-anywhere">{stage?.title ?? 'Choose where to begin'}</h2>
        {stage?.description && <p className="text-sm text-muted-foreground wrap-anywhere">{stage.description}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {stage ? choices.map(edge => <Button variant={choices.length > 1 ? 'outline' : 'default'} key={edge.id}
          className="h-auto min-h-10 max-w-full whitespace-normal break-words" onClick={() => setTrail([...trail, edge.target])}>
          {edge.label || 'Continue'} <ArrowRight aria-hidden="true" /> {analysis.nodes.get(edge.target)?.title}
        </Button>) : starts.map(node => <Button key={node.id} onClick={() => setTrail([node.id])}>{node.title}</Button>)}
      </div>
      {stage && !choices.length && <p role="status" className="text-sm font-medium">Path complete.</p>}
      <div className="flex flex-wrap gap-2 border-t pt-3">
        <Button variant="outline" disabled={trail.length <= 1} onClick={() => setTrail(trail.slice(0, -1))}><CornerUpLeft />Back one step</Button>
        <Button variant="ghost" disabled={!trail.length} onClick={() => setTrail(starts.length === 1 ? [starts[0].id] : [])}><RotateCcw />Restart rehearsal</Button>
      </div>
      {trail.length > 0 && <div><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Path taken</h3>
        <ol className="flex flex-wrap gap-1 text-sm">{trail.map((id, index) => <li key={id} className="rounded bg-muted px-2 py-1 wrap-anywhere">{index + 1}. {analysis.nodes.get(id)?.title}</li>)}</ol></div>}
    </div>
    <WorkflowCanvas graph={graph} selected={stage && { kind: 'node', id: stage.id }} readOnly
      select={() => undefined} connect={() => undefined} move={() => undefined} />
  </section>
}
