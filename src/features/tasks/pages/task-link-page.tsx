import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { taskIdSchema } from '../../../../shared/schemas/tasks'
import { TaskDialogs } from '../components/task-dialogs'
import type { TaskDialogState } from '../components/task-dialog-state'
import { NotFoundPage } from '@/pages/not-found-page'

function LinkedTask({ id }: { id: string }) {
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<TaskDialogState>({ type: 'details', id })
  return <TaskDialogs dialog={dialog} onChange={state => {
    if (state) setDialog(state)
    else void navigate('/tasks', { replace: true })
  }} />
}

export function TaskLinkPage() {
  const { taskId } = useParams()
  const result = taskIdSchema.safeParse(taskId)
  return result.success ? <LinkedTask key={result.data} id={result.data} /> : <NotFoundPage />
}
