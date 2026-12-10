import { useAuth } from '@clerk/react'
import { useState } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useTaskList } from '@/features/tasks/api/task-queries'
import { TaskDialogs } from '@/features/tasks/components/task-dialogs'
import { useTaskDialogs } from '@/features/tasks/components/task-dialog-state'
import { TaskEmpty, TaskError, TaskLoading } from '@/features/tasks/components/task-feedback'
import { dateFromKey, localDateKey } from '@/features/tasks/data/calendar-dates'
import { ExecutionTaskRows, WorkspaceHeading } from './execution-components'
import { addDays, dueGroup } from './execution-data'
import { useLocalWorkflow } from './local-workflow'

const groups = ['Overdue', 'Today', 'Next 7 days', 'Later', 'No due date'] as const
const formatDay = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const noDate = '9999-12-31'
const timelinePreference = z.strictObject({ version: z.literal(1), view: z.enum(['timeline', 'list']) })

function readPreference(key: string) {
  try {
    const stored = localStorage.getItem(key)
    if (stored && stored.length <= 64) return timelinePreference.parse(JSON.parse(stored)).view
  } catch { /* Presentation remains usable with storage disabled. */ }
  return 'timeline'
}

function Timeline({ userId }: { userId: string }) {
  const [offset, setOffset] = useState(0)
  const preferenceKey = 'taskflow:timeline:v1:' + encodeURIComponent(userId)
  const [view, setView] = useState(() => readPreference(preferenceKey))
  const timeline = view === 'timeline'
  function selectView(view: 'timeline' | 'list') {
    setView(view)
    try { localStorage.setItem(preferenceKey, JSON.stringify({ version: 1, view })) }
    catch { /* The current view still changes. */ }
  }
  const day = addDays(localDateKey(new Date()), offset)
  const query = useTaskList({ sort: 'updatedAt', direction: 'desc' })
  const { draft, unavailable } = useLocalWorkflow(userId)
  const { dialog, setDialog } = useTaskDialogs()
  const open = (id: string) => setDialog({ type: 'details', id })
  const markers = (draft?.graph.nodes ?? []).filter(node => node.kind === 'milestone')
  const tasks = query.isSuccess ? [...query.data].sort((a, b) => (a.dueDate ?? noDate).localeCompare(b.dueDate ?? noDate)) : []
  return <div className="space-y-5">
    <WorkspaceHeading title="Timeline" actions={<div role="group" aria-label="Timeline presentation" className="flex gap-2">
      <Button aria-pressed={timeline} variant={timeline ? 'secondary' : 'outline'} onClick={() => selectView('timeline')}>Timeline</Button>
      <Button aria-pressed={!timeline} variant={!timeline ? 'secondary' : 'outline'} onClick={() => selectView('list')}>List</Button>
    </div>}>Plan around due dates and milestones from your saved workflow.</WorkspaceHeading>
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={() => setOffset(value => value - 7)}>Previous week</Button>
      <Button variant="outline" onClick={() => setOffset(0)}>Today</Button>
      <Button variant="outline" onClick={() => setOffset(value => value + 7)}>Next week</Button>
      <p className="text-sm text-muted-foreground" role="status">Reference date: {formatDay.format(dateFromKey(day))}</p>
    </div>
    {unavailable && <p role="status" className="text-sm text-muted-foreground">Saved workflow milestones could not be read.</p>}
    {query.isPending ? <TaskLoading label="Loading timeline" /> : query.isError ? <TaskError error={query.error} retry={() => void query.refetch()} /> : <>
      {!tasks.length && !markers.length && <TaskEmpty title="Nothing on the timeline yet" />}
      <div className={timeline ? 'space-y-3 border-l border-primary/25 pl-3 sm:pl-5' : 'space-y-3'}>
        {groups.map(group => {
          const rows = tasks.filter(task => {
            const bucket = dueGroup(task.dueDate, day)
            return group === (bucket === 'Overdue' && task.status === 'done' ? undefined : bucket)
          })
          const milestones = markers.filter(marker => dueGroup(marker.dueDate, day) === group)
          return <Card className="gap-2 px-4" key={group}>
            <h2 className="font-semibold">{offset !== 0 && group === 'Today' ? 'Reference day' : offset !== 0 && group === 'Overdue' ? 'Before reference date · Open' : group}</h2>
            {rows.length > 0 && <ExecutionTaskRows tasks={rows} open={open} />}
            {milestones.length > 0 && <ul className="space-y-1 text-sm">{milestones.map(marker =>
              <li key={marker.id} className="wrap-anywhere text-muted-foreground"><span className="font-medium text-primary">Planning milestone</span> · {marker.title || 'Untitled milestone'} {marker.dueDate && <time dateTime={marker.dueDate}>· {formatDay.format(dateFromKey(marker.dueDate))}</time>}</li>)}</ul>}
            {!rows.length && !milestones.length && <p className="text-sm text-muted-foreground">Nothing scheduled.</p>}
          </Card>
        })}
        {tasks.some(task => task.status === 'done' && dueGroup(task.dueDate, day) === 'Overdue') && <Card className="gap-2 px-4">
          <h2 className="font-semibold">Completed · Earlier due dates</h2>
          <ExecutionTaskRows tasks={tasks.filter(task => task.status === 'done' && dueGroup(task.dueDate, day) === 'Overdue')} open={open} />
        </Card>}
      </div>
    </>}
    <TaskDialogs dialog={dialog} onChange={setDialog} />
  </div>
}

export function TimelinePage() {
  const { userId } = useAuth()
  return userId ? <Timeline key={userId} userId={userId} /> : null
}
