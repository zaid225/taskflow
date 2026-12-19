import { z } from 'zod'

export const scheduleInput=z.strictObject({
  id:z.uuid(), kind:z.enum(['ticket','sprint']),
  title:z.string().trim().min(3).max(140),
  interval:z.union([z.literal(1),z.literal(7),z.literal(14),z.literal(28)]),
  next:z.iso.date().min(10).max(10),
}).refine(s=>s.kind==='ticket'||s.interval>=7,'Cycles must last at least one week.')
export type ScheduleInput=z.infer<typeof scheduleInput>
export interface Schedule extends ScheduleInput {
  previous:string|null
  history:{date:string;item:string;moved:number;completed:number}[]
}

export function shiftDay(date:string,days:number){
  const start=new Date(date+'T00:00:00Z')
  start.setUTCDate(start.getUTCDate()+days)
  return start.toISOString().slice(0,10)
}
