import type { WorkspaceIssue } from '../../../shared/schemas/project-work'
import { shiftMonth,dateFromKey } from '@/features/tasks/data/calendar-dates'

export function monthSpan(item:Pick<WorkspaceIssue,'dueDate'|'startDate'>,month:string){
  const first=month+'-01'
  const end=shiftMonth(month,1)+'-01'
  const from=item.startDate??item.dueDate
  const to=item.dueDate??item.startDate
  if(!from||!to||from>=end||to<first)return null
  const day=(date:string)=>dateFromKey(date).getTime()/86400000
  const days=day(end)-day(first)
  const start=Math.max(day(from)-day(first),0)
  const stop=Math.min(days,day(to)-day(first)+1)
  return {left:start/days*100+'%',width:(stop-start)/days*100+'%'}
}
