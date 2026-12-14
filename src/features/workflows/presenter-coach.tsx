import { useEffect, useState } from 'react'
import { PresenterCamera, type PresentationControls } from './presenter-camera'
import { Button } from '@/components/ui/button'

const cues = [
  { start: 0, time: '0–15s', text: 'Introduce TaskFlow and show the workflow you are planning.' },
  { start: 15, time: '15–40s', text: 'Walk through two connected steps and explain how ticket drafts are reviewed before creation.' },
  { start: 40, time: '40–70s', text: 'Explain the shared Worker deployment, transaction-scoped ownership, and atomic board moves.' },
  { start: 70, time: '70–90s', text: 'Name the features you excluded and explain one limitation you would address next.' },
]

export function PresenterCoach({ controls }: { controls: PresentationControls }) {
  const [started, setStarted] = useState<number | null>(null)
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    if (started === null) return
    const timer = window.setInterval(() => {
      const elapsed = Math.min(90, Math.floor((performance.now() - started) / 1000))
      setSeconds(elapsed)
      if (elapsed === 90) setStarted(null)
    }, 250)
    return () => window.clearInterval(timer)
  }, [started])

  const active = cues.findLastIndex(cue => cue.start <= seconds)
  return <aside aria-labelledby="presenter-coach" className="space-y-3 rounded-xl border bg-card p-4">
    <div><h2 id="presenter-coach" className="font-semibold">Presenter Coach</h2>
      <p className="text-sm text-muted-foreground">Rehearse a 90-second walkthrough. Camera preview stays in this tab. Use your screen recorder to capture the demo.</p></div>
    <PresenterCamera {...controls} />
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={() => {
        setSeconds(0)
        setStarted(started === null ? performance.now() : null)
      }}>{started === null ? 'Start rehearsal' : 'Reset rehearsal'}</Button>
      <span role="timer" aria-label="Rehearsal time" className="text-sm tabular-nums">{seconds} / 90s</span>
    </div>
    <ol className="grid gap-2 text-sm sm:grid-cols-2">
      {cues.map((cue, index) => <li key={cue.start} aria-current={active === index && seconds < 90 ? 'step' : undefined}
        className="rounded-lg border p-2 text-muted-foreground aria-[current=step]:border-primary aria-[current=step]:bg-accent aria-[current=step]:text-accent-foreground">
        <span className="block font-semibold">{cue.time}</span>{cue.text}
      </li>)}
    </ol>
    {seconds === 90 && <p role="status" className="text-sm font-medium">Rehearsal complete.</p>}
  </aside>
}
