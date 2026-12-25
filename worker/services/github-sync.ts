import { withClerkTransaction } from '../db/authenticated-transaction'
import { openDatabase,type TaskDatabase,type WorkerBindings } from '../db/client'
import { RequestError } from '../lib/api-error'
import { claimGithubJobs,finishGithubJob,lockGithubJob,wasAutoClosed,type GithubJob } from '../repositories/github-delivery-repository'
import { orgProjectRepository } from '../repositories/org-project-repository'
import { organizationRepository } from '../repositories/organization-repository'
import { fetchBoundIssue,githubConfig } from './github-app'
import { orgProjectService } from './org-project-service'

export function githubSyncEnabled(env:WorkerBindings){
  return env.ORGANIZATIONS_ENABLED==='true'&&env.ISSUE_WORKFLOW_ENABLED==='true'&&
    env.GITHUB_WEBHOOK_INTAKE_ENABLED==='true'&&env.GITHUB_AUTOMATIC_SYNC_ENABLED==='true'
}

async function processJob(db:TaskDatabase,env:WorkerBindings,job:GithubJob){
  const {binding_id:bindingId,project_id:project,org_id:org,owner_id:owner,repository,issue_number:issue}=job
  if(!bindingId||!project||!org||!owner||!repository){
    await finishGithubJob(db,job,'ignored')
    return
  }
  const state=await fetchBoundIssue(githubConfig(env),{
    installationId:job.installation_id,repositoryId:job.repository_id,repository,
  },issue)
  await withClerkTransaction(db,owner,async tx=>{
    if(!await lockGithubJob(tx,job)){
      await finishGithubJob(tx,job,'ignored')
      return
    }
    const teams=env.WORKSPACE_TEAMS_ENABLED==='true'
    const repo=orgProjectRepository(tx,org,true,teams,teams&&env.TEAM_SPACES_ENABLED==='true')
    const service=orgProjectService(repo,organizationRepository(tx,owner),owner,org)
    await repo.lock()
    const link=await service.linkedIssue(project,repository+'/issues/'+issue).catch(error=>{
      if(error instanceof RequestError&&(error.status===404||error.status===403))return undefined
      throw error
    })
    const canClose=link&&state==='closed'&&link.status!=='cancelled'&&link.status!=='done'
    const canReopen=link&&state==='open'&&link.status==='done'&&await wasAutoClosed(tx,bindingId,link.ticket,link.revision)
    if(!link||(!canClose&&!canReopen)){
      await finishGithubJob(tx,job,'ignored')
      return
    }
    await service.updateTickets(project,{items:[{id:link.ticket,revision:link.revision}],change:{status:canClose?'done':'todo'}})
    await finishGithubJob(tx,job,'applied',canClose?{ticket:link.ticket,revision:link.revision+1}:undefined)
  })
}

export async function dispatchGithubIssues(env:WorkerBindings,connect=openDatabase){
  if(!githubSyncEnabled(env))return
  const {db,close}=connect(env)
  try{
    for(const job of await claimGithubJobs(db)){
      try {await processJob(db,env,job)}
      catch(error){
        const outcome=error instanceof RequestError&&error.code==='OPEN_DEPENDENCIES'?'conflict':'retry'
        await finishGithubJob(db,job,outcome)
      }
    }
  }finally{await close()}
}
