import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps } from 'react'
import { useLocation } from 'react-router'
import { TaskLoading } from '@/features/tasks/components/task-feedback'

const PlanningPanel = lazy(async () => ({ default: (await import('./planning-panel')).PlanningPanel }))

export function PlanningDisclosure(props: ComponentProps<typeof PlanningPanel>) {
  const location = useLocation()
  const requested = new URLSearchParams(location.search).get('studio') === 'ai'
  const [loaded, setLoaded] = useState(requested)
  const disclosure = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!requested || !disclosure.current) return
    disclosure.current.open = true
    summary.current?.focus()
  }, [requested, location.key])

  return <details ref={disclosure} data-planning-studio className="rounded-xl border bg-card"
    onToggle={event => { if (event.target === event.currentTarget && event.currentTarget.open) setLoaded(true) }}>
    <summary ref={summary} className="control-focus cursor-pointer rounded-xl px-4 py-3 font-semibold">AI Planning Studio</summary>
    {(loaded || requested) && <Suspense fallback={<TaskLoading label="Loading AI Planning Studio" />}><PlanningPanel {...props} /></Suspense>}
  </details>
}
