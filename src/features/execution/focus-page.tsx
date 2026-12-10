import { useAuth } from '@clerk/react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useTaskList, useTaskMutation, useTaskMutationPending } from '@/features/tasks/api/task-queries'
import { TaskDialogs } from '@/features/tasks/components/task-dialogs'
import { useTaskDialogs } from '@/features/tasks/components/task-dialog-state'
import { TaskEmpty, TaskError, TaskLoading } from '@/features/tasks/components/task-feedback'
import { TaskField, TaskSelect } from '@/features/tasks/components/task-fields'
import { ProgressCard, WorkspaceHeading } from './execution-components'
import { maxFocusTasks, readFocus, writeFocus } from './focus-storage'

function loadSelection(userId: string) {
  try { return { ids: readFocus(localStorage, userId), warning: '' } }
  catch { return { ids: [], warning: 'Your saved focus selection could not be read.' } }
}

function FocusWorkspace({ userId }: { userId: string }) {
  const [selection, setSelection] = useState(() => loadSelection(userId))
  const [pick, setPick] = useState('')
  const [clock, setClock] = useState({ started: 0, elapsed: 0 })
  const [now, setNow] = useState(0)
  const query = useTaskList({ sort: 'updatedAt', direction: 'desc' })
  const { dialog, setDialog } = useTaskDialogs()
  const mutation = useTaskMutation()
  const busy = useTaskMutationPending()
  useEffect(() => {
    if (!clock.started) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [clock.started])

  const tasks = query.isSuccess ? query.data : []
  const byId = new Map(tasks.map(task => [task.id, task]))
  const available = tasks.filter(task => !selection.ids.includes(task.id))
  const seconds = Math.floor((clock.elapsed + (clock.started ? Math.max(0, now - clock.started) : 0)) / 1000)
  const formatted = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':')

  function save(ids: string[]) {
    try {
      writeFocus(localStorage, userId, ids)
      setSelection({ ids, warning: '' })
    } catch {
      setSelection({ ids, warning: 'Focus selection could not be saved. These changes will be lost when you leave.' })
    }
  }

  return <div className="space-y-5">
    <WorkspaceHeading title="My Focus">Choose up to five tasks. Your selection stays in this browser, and the timer resets when you leave this page.</WorkspaceHeading>
    <Card className="gap-3 px-4">
      <h2 className="font-semibold">Focus session</h2>
      <p role="timer" aria-label="Focus session elapsed time" className="text-3xl font-semibold tabular-nums">{formatted}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => {
          const time = Date.now()
          setNow(time)
          setClock(clock.started ? { started: 0, elapsed: clock.elapsed + Math.max(0, time - clock.started) } : { ...clock, started: time })
        }}>{clock.started ? 'Stop timer' : 'Start timer'}</Button>
        <Button variant="outline" disabled={!clock.started && !clock.elapsed} onClick={() => setClock({ started: 0, elapsed: 0 })}>Reset timer</Button>
      </div>
    </Card>
    {selection.warning && <p role="alert" className="text-sm">{selection.warning}</p>}
    {query.isPending ? <TaskLoading label="Loading focus tasks" /> : query.isError ? <TaskError error={query.error} retry={() => void query.refetch()} /> : <>
      <ProgressCard label="Focus progress" completed={selection.ids.filter(id => byId.get(id)?.status === 'done').length} total={selection.ids.filter(id => byId.has(id)).length} />
      <div className="flex flex-wrap items-end gap-2">
        <TaskField label="Choose a focus task">{id => <TaskSelect id={id} value={byId.has(pick) ? pick : ''} className="max-w-[min(100%,24rem)]"
          disabled={selection.ids.length >= maxFocusTasks || !available.length} onChange={event => setPick(event.target.value)}>
          <option value="">Select a task</option>{available.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
        </TaskSelect>}</TaskField>
        <Button disabled={!available.some(task => task.id === pick) || selection.ids.length >= maxFocusTasks} onClick={() => {
          if (available.some(task => task.id === pick) && selection.ids.length < maxFocusTasks) {
            save([...selection.ids, pick]); setPick('')
          }
        }}>Add to focus</Button>
      </div>
      {!selection.ids.length ? <TaskEmpty title="No focus tasks selected" /> :
        <ul className="space-y-2">{selection.ids.map(id => {
          const task = byId.get(id)
          return <li key={id} className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2">
            {task ? <Button variant="ghost" className="h-auto min-h-10 max-w-full whitespace-normal wrap-anywhere" onClick={() => setDialog({ type: 'details', id })}>{task.title}</Button>
              : <span className="px-2 text-sm text-muted-foreground">Task unavailable</span>}
            {task && <Button variant="outline" disabled={busy} onClick={() => mutation.mutate({ type: 'update', id, task: { status: task.status === 'done' ? 'todo' : 'done' } })}>
              {task.status === 'done' ? 'Reopen' : 'Complete'}
            </Button>}
            <Button variant="ghost" aria-label={task ? 'Remove ' + task.title + ' from focus' : 'Remove unavailable task from focus'}
              onClick={() => save(selection.ids.filter(item => item !== id))}>Remove</Button>
          </li>
        })}</ul>}
    </>}
    <TaskDialogs dialog={dialog} onChange={setDialog} />
  </div>
}

export function FocusPage() {
  const { userId } = useAuth()
  return userId ? <FocusWorkspace key={userId} userId={userId} /> : null
}
