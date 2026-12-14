import { useAuth } from '@clerk/react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useTaskList } from '@/features/tasks/api/task-queries'
import { TaskDialogs } from '@/features/tasks/components/task-dialogs'
import { useTaskDialogs } from '@/features/tasks/components/task-dialog-state'
import { TaskEmpty, TaskError, TaskLoading } from '@/features/tasks/components/task-feedback'
import { localDateKey } from '@/features/tasks/data/calendar-dates'
import { ExecutionTaskRows, ProgressCard, WorkspaceHeading } from './execution-components'
import { nextTasks, taskOverview, workflowExecution } from './execution-data'
import { useLocalWorkflow } from './local-workflow'

function ExecutionWorkspace({ userId }: { userId: string }) {
  const query = useTaskList({ sort: 'updatedAt', direction: 'desc' })
  const { dialog, setDialog } = useTaskDialogs()
  const { draft, links, unavailable } = useLocalWorkflow(userId)
  const [showWorkflow, setShowWorkflow] = useState(true)
  const states = useMemo(() => draft && query.isSuccess ? workflowExecution(draft.graph, links, query.data) : undefined,
    [draft, links, query.data, query.isSuccess])
  const open = (id: string) => setDialog({ type: 'details', id })
  const tasks = query.isSuccess ? query.data : []
  const metrics = taskOverview(tasks, localDateKey(new Date()))
  const linked = states ? [...states.values()] : []
  const blocked = new Set(linked.flatMap(link => link.task && link.blockers.length && link.task.status !== 'done' ? [link.task.id] : []))
  const recommendations = nextTasks(tasks, blocked).slice(0, 5)
  const recent = [...tasks].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 5)
  return <div className="space-y-5">
    <WorkspaceHeading title="Execution Center" actions={<Button onClick={() => setDialog({ type: 'create' })}>Create task</Button>}>
      See what is moving, what is due, and where your plan needs attention.
    </WorkspaceHeading>
    <nav aria-label="Execution quick actions" className="flex flex-wrap gap-2">
      {([['Board', '/board'], ['Calendar', '/calendar'], ['Workflow Studio', '/workflows'], ['AI Planning Studio', '/workflows?studio=ai']] as const).map(([label, to]) =>
        <Button asChild variant="outline" key={to}><Link to={to}>{label}</Link></Button>)}
    </nav>
    {query.isPending ? <TaskLoading label="Loading execution data" /> : query.isError ? <TaskError error={query.error} retry={() => void query.refetch()} /> : <>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {([
            ['Total tasks', metrics.total], ['In progress', metrics.inProgress], ['Completed', metrics.completed],
            ['Overdue', metrics.overdue], ['High priority', metrics.high], ['Potentially blocked', unavailable ? '—' : blocked.size],
          ] as const).map(([label, count]) => <Card className="gap-1 px-4" key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-2xl font-semibold tabular-nums">{count}</dd></Card>)}
        </dl>
        <p className="text-sm text-muted-foreground">{unavailable ? 'Local workflow data could not be read.' : 'Blockers are advisory and use links from the saved workflow on this device.'}</p>
        {!metrics.total && <TaskEmpty />}
        <div className="grid gap-3 lg:grid-cols-2">
          <ProgressCard label="Workspace progress" completed={metrics.completed} total={metrics.total} />
          {draft && <div className="space-y-2">
            <Button variant="outline" aria-expanded={showWorkflow} onClick={() => setShowWorkflow(show => !show)}>{showWorkflow ? 'Hide' : 'Show'} saved workflow progress</Button>
            {showWorkflow && <><ProgressCard label="Linked ticket progress" completed={linked.filter(link => link.task?.status === 'done').length}
              total={linked.filter(link => link.task).length} />
              <p className="text-sm text-muted-foreground">{linked.filter(link => !link.task).length} linked tickets unavailable · Device-local links</p></>}
          </div>}
        </div>
        <div className="grid gap-3 xl:grid-cols-2">
          <Card className="gap-2 px-4"><h2 className="font-semibold">Recommended next work</h2>
            <p className="text-sm text-muted-foreground">Rule-based suggestions ranked by priority and due date. Known blockers are excluded.</p>
            {recommendations.length ? <ExecutionTaskRows tasks={recommendations} open={open} /> : <p className="text-sm text-muted-foreground">No eligible tasks right now.</p>}
          </Card>
          <Card className="gap-2 px-4"><h2 className="font-semibold">Recently updated</h2>
            {recent.length ? <ExecutionTaskRows tasks={recent} open={open} /> : <p className="text-sm text-muted-foreground">No task updates yet.</p>}
          </Card>
        </div>
    </>}
    <TaskDialogs dialog={dialog} onChange={setDialog} />
  </div>
}

export function ExecutionPage() {
  const { userId } = useAuth()
  return userId ? <ExecutionWorkspace key={userId} userId={userId} /> : null
}
