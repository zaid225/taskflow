import { CalendarDays, Circle, CircleCheck, CircleDashed, ChartNoAxesColumn } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { TaskPriority, TaskStatus } from '../../../../shared/schemas/tasks'
import { statusLabels } from '../data/task-order'

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <Badge variant={priority === 'high' ? 'secondary' : 'outline'} className="capitalize">
      <ChartNoAxesColumn aria-hidden="true"/> {priority} priority
    </Badge>
  )
}

export function StatusBadge({ status, label }: { status: TaskStatus; label?:string }) {
  const Icon={todo:Circle,in_progress:CircleDashed,done:CircleCheck}[status]
  return (
    <Badge variant="outline" className={{todo:'bg-muted text-muted-foreground',in_progress:'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200',done:'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'}[status]}>
      <Icon aria-hidden="true"/> {label??statusLabels[status]}
    </Badge>
  )
}

export function TaskDueDate({ date }: { date: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <CalendarDays className="size-3.5" aria-hidden="true" />
      {date ? <>Due <time dateTime={date}>{dateFormatter.format(new Date(date))}</time></> : 'No due date'}
    </span>
  )
}
