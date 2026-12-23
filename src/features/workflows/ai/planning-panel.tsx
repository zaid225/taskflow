import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { AlertDialog } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect, TaskTextarea } from '@/features/tasks/components/task-fields'
import { looksLikeCredential, makePlanningContext, planningRequestSchema, proposalSchema, resolveProposal,
  type PlanningAction, type PlanningBrief, type PlanningProposal } from '../../../../shared/workflows/ai-planning'
import { analyzeGraph } from '../../../../shared/workflows/graph'
import type { PlanGraph } from '../model'
import { exampleBriefs, examplePlan } from './example-plan'
import { planningApi } from './planning-api'
import { comparePlan, planningHistoryKey, readPlanningHistory, recordApproval, savePlanningHistory } from './planning-history'
import { ProposalReview, type ApplyMode } from './proposal-review'

const initialBrief: PlanningBrief = {
  description: '', stack: '', objective: '', constraints: '', deadline: '', depth: 'standard', maxTasks: 8,
}
const labels: Record<PlanningAction, string> = {
  generate: 'Generate Workflow', refine: 'Refine Selection', breakdown: 'Break Into Tasks',
  dependencies: 'Suggest Dependencies', acceptance: 'Suggest Acceptance Criteria', tests: 'Suggest Tests',
  risks: 'Identify Risks', simplify: 'Simplify Selection',
}
type Pending = { proposal: PlanningProposal; base: PlanGraph; briefSummary: string }
type Confirmation = { title: string; description: string; label: string; run: () => void }

export function PlanningPanel({ canvas, userId, getToken, canvasSelection, disabled, applyGraph }: {
  canvas: PlanGraph
  userId: string
  getToken: () => Promise<string | null>
  canvasSelection?: string
  disabled: boolean
  applyGraph: (graph: PlanGraph) => void
}) {
  const [brief, setBrief] = useState(initialBrief)
  const [selection, setSelection] = useState<string[]>([])
  const [consent, setConsent] = useState(false)
  const provider = useQuery({
    queryKey: ['ai-planning-status', userId],
    queryFn: ({ signal }) => planningApi(getToken).status(signal),
    retry: false,
  })
  const available = provider.isSuccess && provider.data.available
  const checking = provider.isFetching
  const [pending, setPending] = useState<Pending>()
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<Confirmation>()
  const [history, setHistory] = useState(() => {
    try { return { entries: readPlanningHistory(localStorage, userId), error: '' } }
    catch { return { entries: [], error: 'Local planning history could not be read.' } }
  })
  const active = useRef<AbortController | undefined>(undefined)
  const approved = useRef(new Set(history.entries.map(entry => entry.proposalId)))
  const opener = useRef<HTMLElement | null>(null)
  const selected = selection.filter(id => canvas.nodes.some(node => node.id === id))

  useEffect(() => () => { active.current?.abort() }, [])

  function update<K extends keyof PlanningBrief>(key: K, value: PlanningBrief[K]) {
    setBrief(old => ({ ...old, [key]: value }))
  }

  function showExample() {
    if (disabled || active.current) return
    setError('')
    setPending({ proposal: examplePlan(brief), base: canvas, briefSummary: 'Built-in authentication example' })
    setReview(false)
    setMessage('Example preview ready. No provider was called.')
  }

  async function generate(action: PlanningAction) {
    if (disabled || active.current || !consent || !available) return
    const result = planningRequestSchema.safeParse({
      action, brief, consent: true, canvas: action === 'generate' ? null : makePlanningContext(canvas, selected), selected: action === 'generate' ? [] : selected,
    })
    if (!result.success) { setError(result.error.issues[0].message); return }
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort('timeout'), 30_000)
    active.current = controller
    setConsent(false)
    setBusy(true)
    setError('')
    setMessage('Requesting a planning proposal…')
    try {
      const proposal = await planningApi(getToken).generate(result.data, controller.signal)
      controller.signal.throwIfAborted()
      if (proposal.action !== action || proposal.scope.join(':') !== result.data.selected.join(':')) throw Error('The proposal did not match the selected action.')
      setPending({ proposal, base: canvas, briefSummary: labels[action] + ' · ' + brief.depth + ' · up to ' + brief.maxTasks + ' new tasks' })
      setReview(false)
      setMessage('Proposal ready. Review it before applying any changes.')
    } catch (cause) {
      setMessage('')
      if (controller.signal.aborted) setError(controller.signal.reason === 'timeout' ? 'The planning request timed out.' : 'Planning request cancelled.')
      else setError(cause instanceof Error && cause.name !== 'ZodError' ? cause.message : 'The provider response could not be validated.')
    } finally {
      window.clearTimeout(timer)
      active.current = undefined
      setBusy(false)
    }
  }

  function requestConfirmation(value: Confirmation) {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setConfirm(value)
  }

  function apply(mode: ApplyMode) {
    if (!pending || disabled || active.current) return
    const { proposal, base, briefSummary } = pending
    const applyNow = () => {
      if (approved.current.has(proposal.id)) { setError('This proposal has already been approved.'); return }
      if (mode === 'refine' && canvas !== base) { setError('The source canvas changed. Generate a new refinement.'); return }
      if (!proposalSchema.safeParse(proposal).success || looksLikeCredential(JSON.stringify(proposal))) {
        setError('The proposal contains invalid values or possible credentials.')
        return
      }
      const result = resolveProposal(canvas, proposal, mode)
      if (!result.graph) { setError(result.issues[0]); return }
      approved.current.add(proposal.id)
      if (proposal.graph.nodes.length || proposal.graph.edges.length) applyGraph(result.graph)
      const entry = recordApproval(proposal, result.graph, mode, briefSummary)
      const entries = [entry, ...history.entries].slice(0, 12)
      try {
        savePlanningHistory(localStorage, userId, entries)
        setHistory({ entries, error: '' })
      } catch { setHistory({ entries, error: 'The approval could not be saved in browser history.' }) }
      setPending(undefined)
      setReview(false)
      setError('')
      setMessage(proposal.graph.nodes.length || proposal.graph.edges.length
        ? 'Proposal applied. Use Undo to restore the previous canvas.' : 'Planning notes approved. The canvas is unchanged.')
    }
    if (mode === 'replace' && (canvas.nodes.length || canvas.edges.length)) {
      requestConfirmation({ title: 'Replace the canvas?', description: 'This applies the reviewed proposal as a single undoable change.',
        label: 'Confirm replacement', run: applyNow })
    } else applyNow()
  }

  function downloadHistory() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, records: history.entries }, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'taskflow-planning-history.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <>
      <section aria-label="AI Planning Studio" className="min-w-0 space-y-4 p-4 pt-1">
        <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
          <p className="text-muted-foreground">{checking?'Checking local provider…':provider.isError?'Could not check the AI provider.':
            available?('OpenRouter · '+(provider.data.model??'Local model')):'Local AI is disabled or missing configuration.'}</p>
          {provider.isError&&<Button type="button" size="sm" variant="outline" onClick={()=>void provider.refetch()}>Retry provider check</Button>}
          <Button type="button" variant="outline" size="sm" disabled={checking || busy} onClick={() => void provider.refetch()}>Check provider</Button>
        </div>
        <p className="text-sm text-muted-foreground">Provider requests send the brief and the selected step details. Keep credentials and sensitive project data out of these fields.</p>
        <fieldset disabled={busy || disabled} className="min-w-0 space-y-3">
          <label className="block space-y-1 text-sm">Project or feature description
            <TaskTextarea placeholder="What would you like to build? Describe the outcome and who it helps…" className="min-h-32 rounded-xl bg-card p-4 shadow-sm" value={brief.description} rows={3} maxLength={3000} onChange={e => update('description', e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <div className="grid w-full gap-2 sm:grid-cols-3" aria-label="Example briefs">
              {exampleBriefs.map((value,i)=><button key={value} type="button"
                className="control-focus rounded-xl border bg-card p-3 text-left hover:border-primary/50 hover:bg-muted"
                onClick={()=>update('description',value)}>
                <span className="block text-sm font-medium">{['Secure sign-in','Export tasks','Release an API'][i]}</span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{value}</span>
              </button>)}
            </div>
            <Button type="button" variant="outline" onClick={showExample}>Preview built-in example</Button>
          </div>
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            <label className="block min-w-0 space-y-1 text-sm">Technology stack
              <TaskTextarea value={brief.stack} rows={2} maxLength={400} onChange={e => update('stack', e.target.value)} />
            </label>
            <label className="block min-w-0 space-y-1 text-sm">Main objective
              <TaskTextarea value={brief.objective} rows={2} maxLength={600} onChange={e => update('objective', e.target.value)} />
            </label>
          </div>
          <label className="block space-y-1 text-sm">Important constraints
            <TaskTextarea value={brief.constraints} rows={2} maxLength={1200} onChange={e => update('constraints', e.target.value)} />
          </label>
          <div className="grid min-w-0 gap-3 sm:grid-cols-3">
            <label className="block min-w-0 space-y-1 text-sm">Optional deadline
              <Input type="date" value={brief.deadline} onChange={e => update('deadline', e.target.value)} />
            </label>
            <label className="block min-w-0 space-y-1 text-sm">Planning depth
              <TaskSelect value={brief.depth} onChange={e => {
                const value = e.target.value
                if (value === 'quick' || value === 'standard' || value === 'detailed') update('depth', value)
              }}><option value="quick">Quick</option><option value="standard">Standard</option><option value="detailed">Detailed</option></TaskSelect>
            </label>
            <label className="block min-w-0 space-y-1 text-sm">Maximum proposed tasks
              <TaskSelect value={brief.maxTasks} onChange={e => update('maxTasks', Number(e.target.value))}>
                {Array.from({ length: 16 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </TaskSelect>
            </label>
          </div>
          {canvas.nodes.length > 0 && <details className="rounded border p-2">
            <summary className="cursor-pointer text-sm">Steps to refine ({selected.length} selected)</summary>
            {canvasSelection && <Button className="mt-2" type="button" size="sm" variant="outline" onClick={() => setSelection([canvasSelection])}>Use current canvas selection</Button>}
            <div className="mt-2 grid max-h-40 gap-2 overflow-y-auto text-sm sm:grid-cols-2">
              {canvas.nodes.map(node => <label key={node.id} className="flex min-w-0 gap-2 wrap-anywhere">
                <input type="checkbox" checked={selected.includes(node.id)} disabled={selected.length >= 8 && !selected.includes(node.id)}
                  onChange={e => setSelection(e.target.checked ? [...selected, node.id] : selected.filter(id => id !== node.id))} />
                {node.title || node.id}
              </label>)}
            </div>
          </details>}
          {available && <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={consent} onChange={event => setConsent(event.target.checked)} />
            Send the brief and selected workflow context to OpenRouter and its model provider and allow one potentially billable request.
          </label>}
          <div className="flex flex-wrap gap-2">
            {(Object.keys(labels) as PlanningAction[]).map(action => <Button key={action} type="button"
              variant={action === 'generate' ? 'default' : 'outline'} size="sm"
              disabled={!available || !consent || (action === 'generate' ? !brief.description.trim() : !selected.length)}
              onClick={() => void generate(action)}>{labels[action]}</Button>)}
          </div>
        </fieldset>
        {busy && <Button type="button" variant="outline" onClick={() => active.current?.abort()}>Cancel request</Button>}
        {message && <p role="status" className="text-sm">{message}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {pending && !review && <Button type="button" variant="outline" onClick={() => setReview(true)}>Review Proposal</Button>}
        {pending && review && <ProposalReview key={pending.proposal.id} proposal={pending.proposal} base={canvas}
          stale={pending.proposal.action !== 'generate' && pending.base !== canvas} busy={busy || disabled}
          refresh={proposal => setPending({ ...pending, proposal })} approve={apply}
          discard={() => { setPending(undefined); setReview(false); setMessage('Proposal discarded.') }} />}
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer font-medium">Planning history · device local</summary>
          {history.error && <p role="alert" className="mt-2 text-sm text-destructive">{history.error}</p>}
          {!history.entries.length && <p className="mt-2 text-sm text-muted-foreground">No approved plans on this device.</p>}
          {history.entries.map(entry => {
            const diff = comparePlan(canvas, entry.graph)
            return <details key={entry.proposalId} className="mt-2 rounded border p-2 text-sm">
            <summary className="cursor-pointer wrap-anywhere">{entry.title} · {new Date(entry.approvedAt).toLocaleDateString()}</summary>
            <p className="mt-2">{entry.promptSummary} · {entry.model}</p>
            <p>Canvas now: {canvas.nodes.length} steps and {canvas.edges.length} connections. Saved: {entry.graph.nodes.length} steps and {entry.graph.edges.length} connections.</p>
            <p>Restoring adds {diff.added}, changes {diff.changed}, and removes {diff.removed} steps or connections.</p>
            <ul className="list-disc pl-5">{[...entry.changes, ...entry.warnings].map((item, i) => <li key={i}>{item}</li>)}</ul>
            <details className="my-2"><summary className="cursor-pointer">View saved steps and connections</summary>
              <ul className="list-disc pl-5">{entry.graph.nodes.map(node => <li key={node.id}>{node.title}</li>)}</ul>
              <ul className="list-disc pl-5">{entry.graph.edges.map(edge => <li key={edge.id}>
                {entry.graph.nodes.find(node => node.id === edge.source)?.title} → {entry.graph.nodes.find(node => node.id === edge.target)?.title}{edge.label && ' · ' + edge.label}
              </li>)}</ul>
            </details>
            <Button type="button" variant="outline" size="sm" disabled={busy || disabled} onClick={() => requestConfirmation({
              title: 'Restore this version?', description: 'The saved graph replaces the canvas as a single undoable change.',
              label: 'Confirm restore', run: () => { if (!analyzeGraph(entry.graph).issues.length) applyGraph(entry.graph) },
            })}>Restore version</Button>
          </details>
          })}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={!history.entries.length} onClick={downloadHistory}>Export history JSON</Button>
            <Button type="button" size="sm" variant="ghost" disabled={!history.entries.length && !history.error} onClick={() => requestConfirmation({
              title: 'Delete local planning history?', description: 'This clears the planning history for this account on this device.',
              label: 'Delete local history', run: () => {
                try { localStorage.removeItem(planningHistoryKey(userId)); setHistory({ entries: [], error: '' }) }
                catch { setHistory(previous => ({ ...previous, error: 'Browser storage did not allow deletion.' })) }
              },
            })}>Delete local history</Button>
          </div>
        </details>
      </section>
      <AlertDialog.Root open={Boolean(confirm)} onOpenChange={open => { if (!open) setConfirm(undefined) }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
          <AlertDialog.Content onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus() }}
            className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-1/2 space-y-3 rounded-xl border bg-popover p-5 text-popover-foreground">
            <AlertDialog.Title className="font-semibold">{confirm?.title}</AlertDialog.Title>
            <AlertDialog.Description className="text-sm text-muted-foreground">{confirm?.description}</AlertDialog.Description>
            <div className="flex flex-wrap justify-end gap-2">
              <AlertDialog.Cancel asChild><Button variant="outline" type="button">Cancel</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button type="button" onClick={() => confirm?.run()}>{confirm?.label}</Button></AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  )
}
