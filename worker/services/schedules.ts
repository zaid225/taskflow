import { shiftDay,type ScheduleInput } from '../../shared/schemas/schedules'
import { withClerkTransaction } from '../db/authenticated-transaction'
import { openDatabase,type WorkerBindings } from '../db/client'
import { orgProjectRepository } from '../repositories/org-project-repository'
import { organizationRepository } from '../repositories/organization-repository'
import { dueJobs,scheduleRepository,type DueJob } from '../repositories/schedules'
import { orgProjectService } from './org-project-service'

export function schedulesEnabled(env:WorkerBindings){
  return [env.ORGANIZATIONS_ENABLED,env.WORKSPACE_TEAMS_ENABLED,env.TEAM_SPACES_ENABLED,
    env.ISSUE_WORKFLOW_ENABLED,env.PROJECT_SCHEDULES_ENABLED].every(flag=>flag==='true')
}

export function validStart(input:ScheduleInput,today:string){
  return input.next>=today && input.next<=shiftDay(today,366)
}

type Repo=ReturnType<typeof orgProjectRepository>
type Store=ReturnType<typeof scheduleRepository>
type Actions=Pick<ReturnType<typeof orgProjectService>,'authorize'|'add'|'rollover'>

export async function executeSchedule(job:DueJob,repo:Pick<Repo,'lock'|'find'|'items'|'captureCycle'>,
  store:Pick<Store,'list'|'start'|'advance'>,actions:Actions,today:string,commitments=false){
  const project=job.project
  await repo.lock()
  await actions.authorize(project,true)
  const row=(await store.list(project)).find(s=>s.id===job.id)
  if(!row || row.next!==job.expected || row.next>today || (await repo.find(project))?.status==='done')return
  // Coalesce missed runs after a pause into the latest scheduled day.
  const elapsed=(Date.parse(today)-Date.parse(row.next))/86400000
  const date=shiftDay(row.next,elapsed-elapsed%row.interval)
  const next=shiftDay(date,row.interval)
  const item=crypto.randomUUID()
  let moved=0,completed=0
  await actions.add(project,{id:item,kind:row.kind,title:row.title+' · '+date})
  if(row.kind==='sprint'){
    if(!(await store.start(project,item,date,shiftDay(next,-1))).length)throw new Error('Cycle unavailable')
    if(row.previous){
      const work=await repo.items(project)
      const source=work.find(i=>i.kind==='sprint'&&i.id===row.previous)
      if(source && source.status!=='done' && source.status!=='cancelled'){
        const tickets=work.filter(i=>i.kind==='ticket'&&i.sprint===source.id)
        const pending=tickets.filter(i=>i.status!=='done'&&i.status!=='cancelled').map(i=>i.id)
        completed=tickets.filter(i=>i.status==='done').length
        moved=pending.length
        await actions.rollover(project,{source:source.id,target:item,tickets:pending,closeRevision:source.revision})
      }
    }
  }
  if(commitments&&row.kind==='sprint')await repo.captureCycle(project,item)
  const history=[{date,item,moved,completed},...row.history].slice(0,12)
  if(!(await store.advance(job,{next,previous:item,history})).length)throw new Error('Schedule changed')
}

export async function dispatchSchedules(env:WorkerBindings,connect=openDatabase){
  if(!schedulesEnabled(env))return
  const {db,close}=connect(env)
  let failures=0
  try{
    for(const job of await dueJobs(db)){
      try{
        await withClerkTransaction(db,job.actor,async tx=>{
          const repo=orgProjectRepository(tx,job.org,true,true,true)
          const actions=orgProjectService(repo,organizationRepository(tx,job.actor),job.actor,job.org,env.CYCLE_HISTORY_ENABLED==='true',env.CYCLE_COMMITMENTS_ENABLED==='true',env.CYCLE_SCOPE_TIMELINE_ENABLED==='true')
          await executeSchedule(job,repo,scheduleRepository(tx),actions,new Date().toISOString().slice(0,10),env.CYCLE_COMMITMENTS_ENABLED==='true')
        })
      }catch{failures++}
    }
  }finally{await close()}
  if(failures)throw new Error('Some project schedules could not run')
}
