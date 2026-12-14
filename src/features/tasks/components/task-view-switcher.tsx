import { Link } from 'react-router'
import { Button } from '@/components/ui/button'

const views = [
  { id: 'list', label: 'List', to: '/tasks?view=list' },
  { id: 'table', label: 'Table', to: '/tasks?view=table' },
  { id: 'board', label: 'Board', to: '/board' },
  { id: 'calendar', label: 'Calendar', to: '/calendar' },
] as const

export function TaskViewSwitcher({ view }: { view: (typeof views)[number]['id'] }) {
  return (
    <nav aria-label="Task view" className="flex flex-wrap gap-1">
      {views.map(({ id, label, to }) => (
        <Button key={id} size="sm" className="rounded-full border px-3" asChild variant={view === id ? 'secondary' : 'ghost'}>
          <Link to={to} aria-current={view === id ? 'page' : undefined}>{label}</Link>
        </Button>
      ))}
    </nav>
  )
}
