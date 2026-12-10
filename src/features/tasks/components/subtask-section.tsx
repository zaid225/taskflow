import { useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { subtaskTitleSchema, type Subtask } from '../../../../shared/schemas/subtasks'
import { taskErrorMessage } from '../api/task-api'
import { useSubtaskMutation, useSubtasks } from '../api/task-queries'
import { TaskError, TaskLoading } from './task-feedback'
import { TaskField } from './task-fields'

type Edit = { id: string; title: string }

export function SubtaskSection({ taskId }: { taskId: string }) {
  const query = useSubtasks(taskId)
  const mutation = useSubtaskMutation(taskId)
  const progressId = useId()
  const lock = useRef(false)
  const [title, setTitle] = useState('')
  const [editing, setEditing] = useState<Edit | null>(null)
  const [confirm, setConfirm] = useState<Subtask | null>(null)
  const [validation, setValidation] = useState('')
  const [message, setMessage] = useState('')
  const busy = mutation.isPending
  const rows = query.data ?? []
  const completed = rows.filter(row => row.completedAt !== null).length
  const percentage = rows.length ? Math.round(completed * 100 / rows.length) : 0

  async function run(command: Parameters<typeof mutation.mutateAsync>[0], onSuccess: () => void, success: string) {
    if (lock.current) return
    lock.current = true
    setValidation('')
    setMessage('')
    try {
      await mutation.mutateAsync(command)
      onSuccess()
      setMessage(success)
    } catch {
      // Preserve the current form and let the mutation show the sanitized error.
    } finally {
      lock.current = false
    }
  }

  function saveTitle(value: string, id?: string) {
    const parsed = subtaskTitleSchema.safeParse(value)
    if (!parsed.success) {
      setValidation(parsed.error.issues[0].message)
      return
    }
    const input = { title: parsed.data }
    if (id) void run({ type: 'update', id, input }, () => setEditing(null), 'Subtask updated.')
    else void run({ type: 'create', input }, () => setTitle(''), 'Subtask added.')
  }

  return (
    <section aria-label="Subtasks" className="space-y-3 border-t pt-4" aria-busy={busy}>
      <h4 className="font-semibold">Subtasks</h4>
      {query.isPending ? <TaskLoading label="Loading subtasks" />
        : query.isError && !query.data ? <TaskError error={query.error} retry={() => void query.refetch()} />
          : <>
            <div className="space-y-1">
              <p id={progressId} className="text-sm text-muted-foreground">{completed} of {rows.length} completed · {percentage}%</p>
              <progress aria-labelledby={progressId} value={percentage} max={100} className="h-2 w-full accent-primary" />
            </div>
            {!rows.length && <p className="text-sm text-muted-foreground">No subtasks yet.</p>}
            <ul className="divide-y">
              {rows.map(row => (
                <li key={row.id} className="space-y-2 py-2">
                  {editing?.id === row.id ? (
                    <form className="space-y-2" onSubmit={event => { event.preventDefault(); saveTitle(editing.title, row.id) }}>
                      <TaskField label="Edit subtask title" error={validation}>{(id, error) => (
                        <Input id={id} aria-invalid={Boolean(error)} aria-describedby={error} autoFocus maxLength={160}
                          disabled={busy} value={editing.title} onChange={event => setEditing({ id: row.id, title: event.target.value })} />
                      )}</TaskField>
                      <div className="flex gap-2">
                        <Button type="submit" disabled={busy}>Save subtask</Button>
                        <Button type="button" variant="ghost" disabled={busy} onClick={() => { setEditing(null); setValidation(''); mutation.reset() }}>Cancel edit</Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                        <input type="checkbox" className="control-focus size-4 shrink-0 accent-primary"
                          checked={row.completedAt !== null} disabled={busy || !!confirm || !!editing}
                          onChange={event => void run({ type: 'update', id: row.id, input: { completed: event.target.checked } }, () => {}, 'Subtask updated.')} />
                        <span className="wrap-anywhere">{row.title}</span>
                      </label>
                      <Button type="button" variant="ghost" size="sm" disabled={busy || !!confirm || !!editing}
                        aria-label={'Edit subtask ' + row.title} onClick={() => { setEditing({ id: row.id, title: row.title }); setValidation(''); mutation.reset() }}>Edit</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={busy || !!confirm || !!editing}
                        aria-label={'Delete subtask ' + row.title} onClick={() => { setConfirm(row); mutation.reset() }}>Delete</Button>
                    </div>
                  )}
                  {confirm?.id === row.id && <div role="group" aria-label="Confirm subtask deletion" className="rounded-md border bg-muted p-2">
                    <p className="mb-2 text-sm">Delete “{row.title}” permanently?</p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" size="sm" autoFocus disabled={busy} onClick={() => { setConfirm(null); mutation.reset() }}>Cancel deletion</Button>
                      <Button type="button" variant="destructive" size="sm" disabled={busy}
                        onClick={() => void run({ type: 'delete', id: row.id }, () => setConfirm(null), 'Subtask deleted.')}>Delete subtask</Button>
                    </div>
                  </div>}
                </li>
              ))}
            </ul>
            {!confirm && !editing && <form className="space-y-2" onSubmit={event => { event.preventDefault(); saveTitle(title) }}>
              <TaskField label="New subtask" error={validation}>{(id, error) => (
                <Input id={id} aria-invalid={Boolean(error)} aria-describedby={error} maxLength={160} placeholder="Add a step"
                  disabled={busy} value={title} onChange={event => setTitle(event.target.value)} />
              )}</TaskField>
              <Button type="submit" variant="outline" disabled={busy}>Add subtask</Button>
            </form>}
            {query.isError && <TaskError error={query.error} retry={() => void query.refetch()} />}
          </>}
      {busy && <p role="status" className="text-sm">Saving subtask changes…</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
      {mutation.isError && <p role="alert" className="text-sm text-destructive">{taskErrorMessage(mutation.error)}</p>}
    </section>
  )
}
