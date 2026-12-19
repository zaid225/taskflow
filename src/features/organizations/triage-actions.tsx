import { Button } from '@/components/ui/button'
import type { IntakeAction, WorkspaceIssue } from '../../../shared/schemas/project-work'
import { triageQueue } from './issue-tools'

type Props={
  item: Pick<WorkspaceIssue,'title'|'triageAccepted'|'snoozedUntil'>
  busy:boolean
  take:()=>void
  decline?:()=>void
  review:(action:IntakeAction)=>void
}

export function TriageActions({item,busy,take,decline,review}:Props){
  const queue=triageQueue(item)
  return <div role="group" aria-label={'Review '+item.title} className="flex flex-wrap items-center gap-1">
    {item.triageAccepted!==undefined && <>
      {queue==='Snoozed' && item.snoozedUntil && <time dateTime={item.snoozedUntil} className="text-xs">
        Until {new Date(item.snoozedUntil).toLocaleString()}
      </time>}
      {queue!=='Accepted' && <Button size="sm" disabled={busy} onClick={()=>review('accept')}>Accept</Button>}
      {queue==='Incoming'
        ? <Button size="sm" variant="ghost" disabled={busy} onClick={()=>review('snooze')}>Snooze 24h</Button>
        : <Button size="sm" variant="outline" disabled={busy} onClick={()=>review('restore')}>Return to triage</Button>}
    </>}
    <Button size="sm" variant="outline" disabled={busy} onClick={take}>Take issue</Button>
    {decline && <Button size="sm" variant="ghost" disabled={busy} onClick={()=>{
      if(window.confirm('Cancel “'+item.title+'”?'))decline()
    }}>Decline</Button>}
  </div>
}
