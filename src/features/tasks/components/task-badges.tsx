import { CalendarDays, Circle, CircleCheck, CircleDashed, ChartNoAxesColumn } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { TaskPriority } from '../../../../shared/schemas/tasks'
import { issueNames, type IssueStatus } from '../../../../shared/schemas/issue-workflow'
import { CircleX, CircleDot, CircleEllipsis } from 'lucide-react'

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

const tones = {
  gray:'bg-muted text-muted-foreground',
  indigo:'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200',
  green:'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  amber:'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  rose:'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200',
  sky:'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  violet:'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200',
}
export function StatusBadge({ status, label, color }: { status: IssueStatus; label?:string; color?:keyof typeof tones }) {
  const Icon={backlog:CircleEllipsis,in_review:CircleDot,cancelled:CircleX,todo:Circle,in_progress:CircleDashed,done:CircleCheck}[status]
  return (
    <Badge variant="outline" className={tones[color??({backlog:'gray',in_review:'amber',cancelled:'rose',todo:'gray',in_progress:'indigo',done:'green'} as const)[status]]}>
      <Icon aria-hidden="true"/> {label??issueNames[status]}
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
