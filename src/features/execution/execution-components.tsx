import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { PriorityBadge, StatusBadge, TaskDueDate } from '@/features/tasks/components/task-badges'
import type { Task } from '../../../shared/schemas/tasks'

export function WorkspaceHeading({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
    <div className="min-w-0">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">{children}</p>
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </header>
}

export function ProgressCard({ label, completed, total }: { label: string; completed: number; total: number }) {
  return <Card className="gap-3 px-5">
    <h2 className="font-semibold">{label}</h2>
    <p className="text-sm text-muted-foreground">{completed} of {total} completed · {total - completed} remaining</p>
    <progress aria-label={label} value={completed} max={total || 1} className="h-2 w-full accent-primary" />
  </Card>
}

export function ExecutionTaskRows({ tasks, open }: { tasks: readonly Task[]; open: (id: string) => void }) {
  return <ul className="divide-y">
    {tasks.map(task => <li key={task.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2">
      <Button type="button" variant="ghost" className="h-auto min-h-10 min-w-0 max-w-full justify-start whitespace-normal text-left wrap-anywhere"
        onClick={() => open(task.id)}>{task.title}</Button>
      <div className="flex flex-wrap items-center gap-2"><PriorityBadge priority={task.priority} /><StatusBadge status={task.status} /><TaskDueDate date={task.dueDate} /></div>
    </li>)}
  </ul>
}
