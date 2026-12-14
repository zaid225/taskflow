import { useParams } from 'react-router'
import { taskIdSchema } from '../../../shared/schemas/tasks'
import DiscussionPanel from './discussion-panel'

export default function DiscussionPage() {
  const { taskId } = useParams()
  if (!taskId || !taskIdSchema.safeParse(taskId).success) return <p role="alert">Ticket unavailable.</p>
  return <section className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-8">
    <h1 className="text-2xl font-semibold">Ticket discussion</h1>
    <DiscussionPanel key={taskId} id={taskId} />
  </section>
}
