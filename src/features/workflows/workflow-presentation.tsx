import { useMemo, useState } from 'react'
import { Dialog } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { analyzeGraph } from './graph'
import { nodeLabels, type PlanGraph } from './model'
import { WorkflowCanvas } from './workflow-canvas'
import { BranchRehearsal } from './branch-rehearsal'
import { PresenterCoach } from './presenter-coach'

export function WorkflowPresentation({ graph }: { graph: PlanGraph }) {
  const [open, setOpen] = useState(false)
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger asChild><Button variant="outline" disabled={!graph.nodes.length}>Present workflow</Button></Dialog.Trigger>
    {open && <PresentationStages graph={graph} />}
  </Dialog.Root>
}

function PresentationStages({ graph }: { graph: PlanGraph }) {
  const analysis = useMemo(() => analyzeGraph(graph), [graph])
  const stages = analysis.order.length === graph.nodes.length ? analysis.order.flatMap(id => analysis.nodes.get(id) ?? []) : graph.nodes
  const [branchMode, setBranchMode] = useState(false)
  const [index, setIndex] = useState(0)
  const [coach, setCoach] = useState(false)
  const [fitVersion, setFitVersion] = useState(0)
  const stage = stages[index]
  if (!stage) return null

  function step(delta: number) {
    setIndex(index => Math.min(stages.length - 1, Math.max(0, index + delta)))
  }

  return <Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
    <Dialog.Content className="fixed inset-0 z-50 overflow-y-auto bg-background p-4 sm:p-6"
      onKeyDown={event => {
        if (branchMode || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          step(event.key === 'ArrowLeft' ? -1 : 1)
        }
      }}>
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><Dialog.Title className="text-2xl font-semibold">Workflow presentation</Dialog.Title>
            <Dialog.Description className="text-sm text-muted-foreground">{branchMode ? 'Follow a connection to explore its outcome. Escape returns to the editor.' : 'Use Left and Right to move through stages, or Escape to exit.'}</Dialog.Description></div>
          <Dialog.Close asChild><Button variant="outline">Return to editor</Button></Dialog.Close>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Presentation mode">
          <Button variant={branchMode ? 'outline' : 'secondary'} aria-pressed={!branchMode} onClick={() => setBranchMode(false)}>Stage walkthrough</Button>
          <Button variant={branchMode ? 'secondary' : 'outline'} aria-pressed={branchMode} onClick={() => setBranchMode(true)}>Branch rehearsal</Button>
        </div>
        {branchMode ? <BranchRehearsal graph={graph} /> : <>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={index === 0} onClick={() => step(-1)}>Previous stage</Button>
          <Button variant="outline" disabled={index === stages.length - 1} onClick={() => step(1)}>Next stage</Button>
          <Button variant="outline" onClick={() => setFitVersion(version => version + 1)}>Fit canvas</Button>
        </div>
        <section className="space-y-1 rounded-xl border bg-card p-4 wrap-anywhere" aria-live="polite">
          <p className="text-sm text-muted-foreground">{nodeLabels[stage.kind]} · Stage {index + 1} of {stages.length}</p>
          <h2 className="font-semibold">{stage.title || 'Untitled'}</h2>
          {stage.description && <p className="whitespace-pre-wrap text-sm">{stage.description}</p>}
          <p className="text-sm text-muted-foreground">Incoming steps: {(analysis.incoming.get(stage.id) ?? []).map(edge => analysis.nodes.get(edge.source)?.title || 'Untitled').join(', ') || 'None'}</p>
        </section>
        <details className="rounded-xl border bg-card p-3" onToggle={event => setCoach(event.currentTarget.open)}>
          <summary className="cursor-pointer font-medium">Rehearse an on-camera demo <span className="text-sm font-normal text-muted-foreground">· Hands-free controls</span></summary>
          {coach && <div className="mt-3"><PresenterCoach controls={{ title: stage.title, index, count: stages.length, step }} /></div>}
        </details>
        <WorkflowCanvas key={fitVersion} graph={graph} readOnly selected={{ kind: 'node', id: stage.id }}
          select={selection => {
            if (selection?.kind !== 'node') return
            const next = stages.findIndex(node => node.id === selection.id)
            if (next >= 0) setIndex(next)
          }} connect={() => undefined} move={() => undefined} />
        </>}
      </div>
    </Dialog.Content>
  </Dialog.Portal>
}
