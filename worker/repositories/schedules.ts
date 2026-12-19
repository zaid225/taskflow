import { and,eq,sql } from 'drizzle-orm'
import type { Schedule,ScheduleInput } from '../../shared/schemas/schedules'
import { projectSchedules as schedules,projectWork } from '../db/schema'
import type { TaskTransaction } from '../db/authenticated-transaction'
import type { TaskDatabase } from '../db/client'

export type DueJob={id:string;project:string;org:string;actor:string;expected:string}
export async function dueJobs(db:TaskDatabase){
  return (await db.execute<DueJob>(sql`select * from taskflow_org.due_schedules()`)).rows
}

export function scheduleRepository(tx:TaskTransaction){
  const match=(project:string,id:string)=>and(eq(schedules.project,project),eq(schedules.id,id))
  return {
    list:(project:string)=>tx.select({id:schedules.id,title:schedules.title,kind:schedules.kind,
      interval:schedules.interval,next:schedules.next,previous:schedules.previous,history:schedules.history})
      .from(schedules).where(eq(schedules.project,project)).orderBy(schedules.next,schedules.id),
    insert:async(project:string,actor:string,input:ScheduleInput)=>
      (await tx.execute(sql`insert into ${schedules}(id,project_id,actor,kind,title,interval_days,next_date)
        values(${input.id},${project},${actor},${input.kind},${input.title},${input.interval},${input.next})
        on conflict do nothing returning id`)).rows,
    remove:(project:string,id:string)=>tx.delete(schedules).where(match(project,id)).returning({id:schedules.id}),
    start:(project:string,id:string,startDate:string,dueDate:string)=>tx.update(projectWork)
      .set({startDate,dueDate,status:'in_progress',revision:2})
      .where(and(eq(projectWork.projectId,project),eq(projectWork.id,id),eq(projectWork.kind,'sprint'),eq(projectWork.revision,1)))
      .returning({id:projectWork.id}),
    advance:(job:DueJob,patch:Pick<Schedule,'previous'|'next'|'history'>)=>tx.update(schedules)
      .set(patch).where(and(match(job.project,job.id),eq(schedules.next,job.expected))).returning({id:schedules.id}),
  }
}
