import { useAuth } from '@clerk/react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { AlertDialog } from 'radix-ui'
import { useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { TaskDialogs } from '@/features/tasks/components/task-dialogs'
import { useTaskDialogs } from '@/features/tasks/components/task-dialog-state'
import { TaskError, TaskLoading } from '@/features/tasks/components/task-feedback'
import { PriorityBadge, StatusBadge, TaskDueDate } from '@/features/tasks/components/task-badges'
import { completedBranches, workflowExecution } from '@/features/execution/execution-data'
import { taskKeys, useTaskList } from '@/features/tasks/api/task-queries'
import { createTaskApi, TaskApiError } from '@/features/tasks/api/task-api'
import { canCreate, createTickets } from './create-tickets'
import { analyzeGraph, analyzeImpact, generateTickets, taskInput } from './graph'
import { addConnection, graphHistory, removeItem } from './history'
import { emptyGraph, makeNode, maxEdges, maxNodes, nodeLabels, nodeTypes, type PlanGraph, type PlanNode, type ReviewTicket, type SavedDraft } from './model'
import { creationKey, parseWorkflowImport, readDraft, readLedger, saveDraft, type CreationLedger } from './storage'
import { templateNames, workflowTemplate } from './templates'
import { TicketReview } from './ticket-review'
import { WorkflowCanvas, type Selection } from './workflow-canvas'
import { PlanningDisclosure } from './ai/planning-disclosure'
import { WorkflowPresentation } from './workflow-presentation'
import { WorkflowProperties } from './workflow-properties'

type Confirmation = { title: string; description: string; label: string; action: () => void }

function loadDraft(userId: string) {
  try { return { draft: readDraft(localStorage, userId) } }
  catch { return { draft: undefined, warning: 'The saved workflow could not be read. Import a backup or save a new draft.' } }
}

function loadLedger(userId: string) {
  try { return { entries: readLedger(localStorage, userId) } }
  catch { return { entries: {} as CreationLedger, warning: 'Creation history could not be read. Task creation is paused to prevent duplicates.' } }
}

function WorkflowEditor({ userId, getToken }: { userId: string; getToken: () => Promise<string | null> }) {
  const client = useQueryClient()
  const [initial] = useState(() => loadDraft(userId))
  const [tracking, setTracking] = useState(() => loadLedger(userId))
  const [history, dispatch] = useReducer(graphHistory, { past: [], current: initial.draft?.graph ?? emptyGraph, future: [] })
  const [review, setReview] = useState<ReviewTicket[]>(initial.draft?.review ?? [])
  const [showReview, setShowReview] = useState(Boolean(initial.draft?.review.length))
  const [branchReviewed, setBranchReviewed] = useState(false)
  const [selected, select] = useState<Selection>()
  const [canvasVersion, setCanvasVersion] = useState(0)
  const [kind, setKind] = useState<PlanNode['kind']>('task')
  const [target, setTarget] = useState('')
  const [template, setTemplate] = useState(templateNames[0])
  const [confirmation, confirm] = useState<Confirmation>()
  const [message, setMessage] = useState(initial.warning ?? (initial.draft ? 'Saved draft restored.' : ''))
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const batch = useRef<AbortController | undefined>(undefined)
  const confirmationOpener = useRef<HTMLElement | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [params, setParams] = useSearchParams()
  const execution = params.get('mode') === 'execution' && params.get('studio') !== 'ai'
  function setExecution(enabled: boolean) {
    const next = new URLSearchParams(params)
    next.delete('studio')
    if (enabled) next.set('mode', 'execution')
    else next.delete('mode')
    void setParams(next, { replace: true })
  }
  const { dialog, setDialog } = useTaskDialogs()
  const taskQuery = useTaskList({ sort: 'updatedAt', direction: 'desc' }, execution)
  const graph = history.current
  const analysis = useMemo(() => analyzeGraph(graph), [graph])
  const executionStates = useMemo(() => execution && taskQuery.isSuccess && !tracking.warning
    ? workflowExecution(graph, tracking.entries, taskQuery.data) : undefined,
  [execution, graph, taskQuery.data, taskQuery.isSuccess, tracking])
  const finishedBranches = useMemo(() => executionStates ? completedBranches(analysis, executionStates) : [], [analysis, executionStates])
  const openTask = (id: string) => setDialog({ type: 'details', id })
  const node = selected?.kind === 'node' ? analysis.nodes.get(selected.id) : undefined
  const edge = selected?.kind === 'edge' ? graph.edges.find(edge => edge.id === selected.id) : undefined
  const impact = node ? analyzeImpact(node.id, analysis) : undefined
  const generated = useMemo(() => generateTickets(analysis), [analysis])
  const reviewIds = new Set(generated.map(ticket => ticket.draft.nodeId))
  const tickets = review.filter(ticket => reviewIds.has(ticket.nodeId))
  const nameOf = (id: string) => analysis.nodes.get(id)?.title || id
  const creationEnabled = import.meta.env.VITE_WORKFLOW_TASK_CREATION === 'true' && !tracking.warning && Boolean(navigator.locks)

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === creationKey(userId)) setTracking(loadLedger(userId))
    }
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('storage', sync)
      batch.current?.abort()
    }
  }, [userId])

  function updateGraph(edit: (graph: PlanGraph) => PlanGraph, reviewBecomesStale = true) {
    if (running.current) return
    dispatch(edit)
    if (reviewBecomesStale) {
      setShowReview(false)
      setBranchReviewed(false)
    }
  }

  function changeHistory(direction: 'undo' | 'redo') {
    dispatch(direction)
    setShowReview(false)
    setBranchReviewed(false)
    select(undefined)
  }

  function removeSelected() {
    if (selected && (node || edge)) {
      updateGraph(graph => removeItem(graph, selected))
      select(undefined)
    }
  }

  function editNode(fields: Partial<PlanNode>) {
    if (!node) return
    updateGraph(graph => ({ ...graph, nodes: graph.nodes.map(item => item.id === node.id ? { ...item, ...fields } : item) }), !fields.position)
    if (!fields.position) setReview(previous => previous.filter(ticket => ticket.nodeId !== node.id))
  }

  function addStep() {
    if (graph.nodes.length >= maxNodes) return
    const anchor = node?.position
    const step = makeNode(kind, anchor
      ? { x: Math.min(100_000, anchor.x + 225), y: anchor.y }
      : { x: (graph.nodes.length % 4) * 235, y: Math.floor(graph.nodes.length / 4) * 125 })
    updateGraph(graph => ({ ...graph, nodes: [...graph.nodes, step] }))
    select({ kind: 'node', id: step.id })
  }

  function duplicate() {
    if (!node || graph.nodes.length >= maxNodes) return
    const copy = {
      ...node, id: crypto.randomUUID(), title: node.title.slice(0, 153) + ' (copy)',
      position: { x: Math.min(100_000, node.position.x + 48), y: Math.min(100_000, node.position.y + 48) },
    }
    updateGraph(graph => ({ ...graph, nodes: [...graph.nodes, copy] }))
    select({ kind: 'node', id: copy.id })
  }

  function connect(source: string, target: string) {
    if (graph.edges.length >= maxEdges) { setMessage('The workflow has reached its connection limit.'); return }
    updateGraph(graph => addConnection(graph, source, target))
  }

  function currentDraft(): SavedDraft {
    const taskIds = new Set(graph.nodes.filter(node => node.kind === 'task').map(node => node.id))
    return { graph, review: review.filter(ticket => taskIds.has(ticket.nodeId)) }
  }

  function persist() {
    try { saveDraft(localStorage, userId, currentDraft()); setMessage('Workflow draft saved in this browser.'); return true }
    catch { setMessage('The draft could not be saved. Export a backup or free up browser storage.'); return false }
  }

  function replaceDraft(draft: SavedDraft) {
    updateGraph(() => draft.graph)
    setCanvasVersion(version => version + 1)
    setReview(draft.review)
    setShowReview(Boolean(draft.review.length))
    select(undefined)
    setTarget('')
  }

  function askConfirmation(value: Confirmation) {
    confirmationOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    confirm(value)
  }

  function askReplace(title: string, action: () => void) {
    if (!graph.nodes.length && !graph.edges.length) { action(); return }
    askConfirmation({ title, description: 'This replaces the current canvas. Existing task creation records stay in this browser.', label: 'Replace workflow', action })
  }

  async function importFile(file: File) {
    try {
      if (file.size > 8 * 1024 * 1024) throw Error('This workflow file is too large.')
      const draft = parseWorkflowImport(await file.text())
      askReplace('Import this workflow?', () => { replaceDraft(draft); setMessage('Workflow imported. Save the draft to keep it after refresh.') })
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The workflow file could not be read.') }
  }

  function exportFile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(currentDraft(), null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'taskflow-workflow-v1.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function generate() {
    if (!generated.length) return
    const saved = new Map(review.map(ticket => [ticket.nodeId, ticket]))
    setReview(generated.map(ticket => saved.get(ticket.draft.nodeId) ?? ticket.draft))
    setBranchReviewed(false)
    setShowReview(true)
    window.requestAnimationFrame(() => document.getElementById('ticket-review')?.scrollIntoView?.({ block: 'start' }))
  }

  async function submit() {
    if (running.current || !creationEnabled || analysis.issues.length) return
    const approved = tickets.filter(ticket => ticket.selected && canCreate(tracking.entries[ticket.nodeId]))
    if (!approved.length || approved.some(ticket => !taskInput(ticket).success)) return
    const approvedIds = new Set(approved.map(ticket => ticket.nodeId))
    if (!branchReviewed && generated.some(ticket => ticket.branchReview && approvedIds.has(ticket.draft.nodeId))) return
    if (!persist()) return
    running.current = true
    setBusy(true)
    const controller = new AbortController()
    batch.current = controller
    try {
      await navigator.locks.request(creationKey(userId), { ifAvailable: true }, async lock => {
        if (!lock) { setMessage('Another tab is creating tickets. Wait for it to finish.'); return }
        const session = await getToken()
        if (!session) { setMessage('Sign in again before creating tasks.'); return }
        const api = createTaskApi(async () => session)
        let attempted = false
        try {
          await createTickets({
            storage: localStorage, userId, tickets: approved, signal: controller.signal,
            create: async input => {
              attempted = true
              const task = await api.create(input)
              client.setQueryData(taskKeys.item(task.id), task)
              return task
            },
            report: (entries, warning) => setTracking({ entries, warning }),
          })
        } finally {
          if (attempted) await client.invalidateQueries({ queryKey: taskKeys.all })
        }
        if (!attempted) setTracking(loadLedger(userId))
        setMessage(attempted ? 'Batch finished. Check each ticket’s result in the review.' : 'No new tickets were sent.')
      })
    } catch (error) {
      setMessage(error instanceof TaskApiError ? error.message : 'Ticket creation could not start or finish. Check the review before retrying.')
    } finally {
      running.current = false
      batch.current = undefined
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4" onKeyDown={event => {
      if (busy || execution || event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="alertdialog"], [data-planning-studio]')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault(); changeHistory(event.shiftKey ? 'redo' : 'undo')
      } else if (event.key === 'Delete' && selected) {
        event.preventDefault(); removeSelected()
      }
    }}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-3xl font-semibold tracking-tight">Workflows</h1>
          <p className="mt-1 text-muted-foreground">Draw a process, then review the tasks it suggests.</p></div>
        <div className="flex flex-wrap gap-2">
          <WorkflowPresentation graph={graph} />
          {!execution && <Button type="button" disabled={busy || !generated.length} onClick={generate}>Generate Ticket Drafts</Button>}
        </div>
      </header>
      <p className="text-sm text-muted-foreground">Drafts and creation records stay in this browser for your account. They are not synchronized between devices.</p>
      <div role="group" aria-label="Workflow canvas mode" className="flex flex-wrap gap-2">
        <Button variant={execution ? 'outline' : 'secondary'} aria-pressed={!execution} disabled={busy} onClick={() => setExecution(false)}>Planning</Button>
        <Button variant={execution ? 'secondary' : 'outline'} aria-pressed={execution} disabled={busy} onClick={() => setExecution(true)}>Execution</Button>
      </div>
      {execution ? <section aria-label="Workflow execution" className="space-y-3">
        <p className="text-sm text-muted-foreground">Status comes from your authenticated tasks. Blockers are advisory. Conditional branches require review.</p>
        {taskQuery.isPending ? <TaskLoading label="Loading linked tasks" /> : taskQuery.isError && <TaskError error={taskQuery.error} retry={() => void taskQuery.refetch()} />}
        <TaskSelect aria-label="Inspect workflow step" className="w-auto max-w-full" value={node?.id ?? ''} onChange={event => {
          select(event.target.value ? { kind: 'node', id: event.target.value } : undefined)
        }}>
          <option value="">Inspect a step</option>
          {graph.nodes.map(step => <option key={step.id} value={step.id}>{nameOf(step.id)}</option>)}
        </TaskSelect>
        <WorkflowCanvas graph={graph} selected={selected} select={select} connect={() => undefined} move={() => undefined}
          impact={impact} execution={executionStates} openTask={openTask} readOnly />
        {finishedBranches.length > 0 && <p className="text-sm">Completed branch work: {finishedBranches.map(branch => nameOf(branch.decision) + ' · ' + branch.label).join(', ')}.</p>}
        {executionStates && (executionStates.size ? <ul className="grid gap-2 sm:grid-cols-2">
          {[...executionStates].map(([id, state]) => <li key={id} className="min-w-0 space-y-2 rounded-lg border bg-card p-3 wrap-anywhere">
            <p className="font-medium">{nameOf(id)}</p>
            <p className="text-sm text-muted-foreground">{state.state}{state.needsReview && state.state !== 'Review dependencies' ? ' · Dependencies need review' : ''}</p>
            {state.blockers.length > 0 && <p className="text-sm">Waiting on {state.blockers.map(nameOf).join(', ')}</p>}
            {state.task && <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={state.task.status} /><PriorityBadge priority={state.task.priority} /><TaskDueDate date={state.task.dueDate} />
              <Button variant="outline" size="sm" onClick={() => { if (state.task) openTask(state.task.id) }}>Open {nameOf(id)}</Button>
            </div>}
          </li>)}
        </ul> : <p className="text-sm">No tickets are linked to this workflow in this browser.</p>)}
      </section> : null}
      <fieldset hidden={execution} disabled={busy} className="space-y-4 disabled:opacity-75">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
          <TaskSelect aria-label="Step to add" value={kind} className="w-auto" onChange={e => {
            const selected = nodeTypes.find(kind => kind === e.target.value)
            if (selected) setKind(selected)
          }}>{nodeTypes.map(kind => <option value={kind} key={kind}>{nodeLabels[kind]}</option>)}</TaskSelect>
          <Button type="button" variant="outline" disabled={graph.nodes.length >= maxNodes} onClick={addStep}>Add step</Button>
          <Button type="button" variant="ghost" disabled={!history.past.length} onClick={() => changeHistory('undo')}>Undo</Button>
          <Button type="button" variant="ghost" disabled={!history.future.length} onClick={() => changeHistory('redo')}>Redo</Button>
          <Button type="button" variant="ghost" disabled={!node || graph.nodes.length >= maxNodes} onClick={duplicate}>Duplicate step</Button>
          <Button type="button" variant="ghost" disabled={!node && !edge} onClick={removeSelected}>Delete selection</Button>
          <Button type="button" variant="ghost" disabled={!graph.nodes.length && !graph.edges.length} onClick={() =>
            askReplace('Clear this workflow?', () => replaceDraft({ graph: emptyGraph, review: [] }))}>Clear</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TaskSelect className="w-auto max-w-full" aria-label="Starter template" value={template} onChange={e => setTemplate(e.target.value)}>
            {templateNames.map(name => <option key={name}>{name}</option>)}
          </TaskSelect>
          <Button type="button" variant="outline" onClick={() => askReplace('Load this template?', () => replaceDraft({ graph: workflowTemplate(template), review: [] }))}>Load template</Button>
          <Button type="button" variant="outline" onClick={persist}>Save draft</Button>
          <Button type="button" variant="outline" onClick={exportFile}>Export JSON</Button>
          <input ref={fileInput} hidden type="file" accept=".json,application/json" aria-label="Workflow JSON file" onChange={e => {
            const file = e.target.files?.[0]
            e.currentTarget.value = ''
            if (file) void importFile(file)
          }} />
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>Import JSON</Button>
        </div>
        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-3">
            <div className={busy ? 'pointer-events-none' : undefined}>
              {!execution && <WorkflowCanvas key={canvasVersion} graph={graph} selected={selected} select={select} connect={connect} impact={impact}
                move={positions => updateGraph(graph => {
                  const changed = graph.nodes.some(node => positions[node.id] && (positions[node.id].x !== node.position.x || positions[node.id].y !== node.position.y))
                  return changed ? { ...graph, nodes: graph.nodes.map(node => positions[node.id] ? { ...node, position: positions[node.id] } : node) } : graph
                }, false)} />}
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
              <TaskSelect aria-label="Select a step or connection" className="w-auto max-w-full" value={node || edge ? selected?.kind + ':' + selected?.id : ''} onChange={e => {
                const [kind, id] = e.target.value.split(':')
                select(kind === 'node' || kind === 'edge' ? { kind, id } : undefined)
                setTarget('')
              }}>
                <option value="">Select a step or connection</option>
                <optgroup label="Steps">{graph.nodes.map(node => <option key={node.id} value={'node:' + node.id}>{node.title || 'Untitled'}</option>)}</optgroup>
                <optgroup label="Connections">{graph.edges.map(edge => <option key={edge.id} value={'edge:' + edge.id}>{nameOf(edge.source)} → {nameOf(edge.target)}</option>)}</optgroup>
              </TaskSelect>
              {node && <><TaskSelect aria-label="Connection target" className="w-auto max-w-full" value={target} onChange={e => setTarget(e.target.value)}>
                <option value="">Connect to…</option>
                {graph.nodes.filter(other => other.id !== node.id).map(other => <option key={other.id} value={other.id}>{other.title || 'Untitled'}</option>)}
              </TaskSelect>
              <Button type="button" variant="outline" disabled={!target || !analysis.nodes.has(target) || target === node.id || graph.edges.some(edge => edge.source === node.id && edge.target === target)}
                onClick={() => { connect(node.id, target); setTarget('') }}>Connect</Button></>}
            </div>
          </div>
          <WorkflowProperties node={node} edge={edge} phases={graph.nodes.filter(node => node.kind === 'phase')} editNode={editNode} editEdge={label => updateGraph(graph => ({
            ...graph, edges: graph.edges.map(item => item.id === edge?.id ? { ...item, label } : item),
          }))} />
        </div>
      </fieldset>
      <div hidden={execution}><PlanningDisclosure canvas={graph} userId={userId} getToken={getToken} canvasSelection={node?.id} disabled={busy}
        applyGraph={next => {
          if (running.current) return
          const previous = new Map(graph.nodes.map(node => [node.id, node]))
          const unchanged = new Set(next.nodes.filter(node => previous.get(node.id) === node).map(node => node.id))
          setReview(current => current.filter(ticket => unchanged.has(ticket.nodeId)))
          updateGraph(() => next)
          setCanvasVersion(version => version + 1)
          select(undefined)
        }} /></div>
      <TaskDialogs dialog={dialog} onChange={setDialog} />
      {message && <p role="status" className="rounded-lg border bg-card px-3 py-2 text-sm">{message}</p>}
      {tracking.warning && <p role="alert" className="text-sm text-destructive">{tracking.warning}</p>}
      <section aria-labelledby="workflow-validation" className="space-y-2 rounded-xl border bg-card p-4 wrap-anywhere">
        <h2 id="workflow-validation" className="font-semibold">Validation and impact</h2>
        <p role="status" className="text-sm">{analysis.issues.length
          ? `${analysis.issues.length} issue${analysis.issues.length === 1 ? '' : 's'} to resolve before generating tickets.`
          : `Valid workflow · ${generated.length} task step${generated.length === 1 ? '' : 's'}.`}</p>
        {analysis.issues.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {analysis.issues.map((issue, index) => <li key={index}>{issue}</li>)}
        </ul>}
        {analysis.disconnected.length > 0 && <p className="text-sm">Disconnected work: {analysis.disconnected.map(nameOf).join(', ')}.</p>}
        {analysis.longest.length > 1 && !analysis.issues.length && <p className="text-sm">Longest path ({analysis.longest.length} steps): {analysis.longest.map(nameOf).join(' → ')}.</p>}
        {impact && <div className="space-y-1 text-sm">
          <p>Direct task dependencies: {impact.dependencies.map(nameOf).join(', ') || 'None'}.</p>
          <p>Downstream tasks potentially blocked: {impact.dependents.map(nameOf).join(', ') || 'None'}.</p>
        </div>}
      </section>
      {!execution && showReview && tickets.length > 0 && <TicketReview tickets={tickets} generated={generated} ledger={tracking.entries} busy={busy}
        creationEnabled={creationEnabled} nameOf={nameOf} branchReviewed={branchReviewed} setBranchReviewed={setBranchReviewed}
        update={(id, fields) => {
          setReview(previous => previous.map(ticket => ticket.nodeId === id ? { ...ticket, ...fields } : ticket))
          if (fields.selected !== undefined) setBranchReviewed(false)
        }}
        onCancel={() => setShowReview(false)}
        onConfirm={count => askConfirmation({ title: `Create ${count} task${count === 1 ? '' : 's'}?`,
          description: 'TaskFlow will send the selected drafts to your authenticated Tasks API.', label: 'Confirm task creation', action: () => void submit() })} />}
      <AlertDialog.Root open={Boolean(confirmation)} onOpenChange={open => { if (!open) confirm(undefined) }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
          <AlertDialog.Content onCloseAutoFocus={event => {
            event.preventDefault()
            if (confirmationOpener.current?.isConnected) confirmationOpener.current.focus()
          }} className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-1/2 space-y-3 rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg">
            <AlertDialog.Title className="font-semibold">{confirmation?.title}</AlertDialog.Title>
            <AlertDialog.Description className="text-sm text-muted-foreground">{confirmation?.description}</AlertDialog.Description>
            <div className="flex flex-wrap justify-end gap-2">
              <AlertDialog.Cancel asChild><Button variant="outline" type="button">Cancel</Button></AlertDialog.Cancel>
              <AlertDialog.Action asChild><Button type="button" onClick={() => confirmation?.action()}>{confirmation?.label}</Button></AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  )
}

export function WorkflowsPage() {
  const { userId, getToken } = useAuth()
  return userId ? <WorkflowEditor key={userId} userId={userId} getToken={getToken} /> : null
}
