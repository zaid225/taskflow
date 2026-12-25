import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { openDatabase, TaskDatabase, WorkerBindings } from '../db/client'
import { RequestError } from '../lib/api-error'
import { enqueueIssueDelivery, githubVerificationCutoff, removedRepositoryCandidates, unlinkInactiveGithubInstallation, unlinkRemovedRepositories } from '../repositories/github-delivery-repository'
import { githubConfig, installationIsInactive, removedRepositoryBindings, verifyDelivery } from './github-app'
import { githubSyncEnabled } from './github-sync'

const trackedAction=z.object({action:z.enum(['closed','reopened'])})
const change = trackedAction.extend({
  installation:z.object({id:z.int().positive()}),
  repository:z.object({id:z.int().positive()}),
  issue:z.object({number:z.int().min(1).max(2_147_483_647),pull_request:z.never().optional()}),
})

export type IssueDelivery = {
  id:string
  digest:string
  installationId:number
  repositoryId:number
  issueNumber:number
  action:z.infer<typeof change>['action']
}

const inactiveAction=z.object({action:z.enum(['deleted','suspend'])})
const inactiveInstallation=inactiveAction.extend({installation:z.object({id:z.int().positive()})})
const removedAction=z.object({action:z.literal('removed')})
const removedRepositories=removedAction.extend({
  installation:inactiveInstallation.shape.installation,
  repositories_removed:z.array(z.object({id:z.int().positive()})).min(1),
})

export async function receiveGithubDelivery(env:WorkerBindings,connect:typeof openDatabase,body:Uint8Array,
  signature:string|undefined,event:string|undefined,delivery:string|undefined) {
  const secret=env.GITHUB_WEBHOOK_SECRET
  if(!secret||secret===env.GITHUB_TOKEN_ENCRYPTION_KEY||secret.length<32)
    throw new RequestError(503,'HOOK_DISABLED','Webhook unavailable.')
  if(!verifyDelivery(secret,signature,body))
    throw new RequestError(403,'HOOK_INVALID','Invalid signature.')
  if(env.GITHUB_WEBHOOK_INTAKE_ENABLED!=='true')return
  const checkInstallation=event==='installation'&&githubSyncEnabled(env)
  const checkRepositories=event==='installation_repositories'&&githubSyncEnabled(env)
  if(event!=='issues'&&!checkInstallation&&!checkRepositories)return

  let candidate:unknown
  try {candidate=JSON.parse(new TextDecoder().decode(body))}
  catch {throw new RequestError(400,'HOOK_INVALID','Invalid webhook payload.')}
  if(checkRepositories){
    if(!removedAction.safeParse(candidate).success)return
    const parsed=removedRepositories.safeParse(candidate)
    if(!parsed.success)throw new RequestError(400,'HOOK_INVALID','Invalid repository removal delivery.')
    const {installation:{id},repositories_removed}=parsed.data
    const repositories=[...new Set(repositories_removed.map(repository=>repository.id))]
    const bindings=await persistDelivery(env,connect,db=>removedRepositoryCandidates(db,id,repositories))
    if(!bindings.length)return
    if(bindings.length>20)throw new RequestError(503,'HOOK_RETRY','Disconnect the removed repositories in their projects.')
    const removed=await removedRepositoryBindings(githubConfig(env),id,bindings)
    if(removed.length)await persistDelivery(env,connect,db=>unlinkRemovedRepositories(db,id,removed))
    return
  }
  if(checkInstallation){
    if(!inactiveAction.safeParse(candidate).success)return
    const parsed=inactiveInstallation.safeParse(candidate)
    if(!parsed.success)throw new RequestError(400,'HOOK_INVALID','Invalid installation delivery.')
    const installationId=parsed.data.installation.id
    const cutoff=await persistDelivery(env,connect,githubVerificationCutoff)
    if(await installationIsInactive(githubConfig(env),installationId)){
      await persistDelivery(env,connect,db=>unlinkInactiveGithubInstallation(db,installationId,cutoff))
    }
    return
  }
  if(!trackedAction.safeParse(candidate).success)return
  const parsed=change.safeParse(candidate)
  if(!parsed.success)throw new RequestError(400,'HOOK_INVALID','Invalid issue delivery.')
  const id=z.uuid().safeParse(delivery)
  if(!id.success)throw new RequestError(400,'HOOK_INVALID','Invalid delivery identifier.')
  const {action,installation,repository,issue}=parsed.data
  await persistDelivery(env,connect,db=>enqueueIssueDelivery(db,{
    id:id.data,digest:createHash('sha256').update(body).digest('hex'),
    installationId:installation.id,repositoryId:repository.id,issueNumber:issue.number,action,
  }))
}

async function persistDelivery<T>(env:WorkerBindings,connect:typeof openDatabase,
  action:(db:TaskDatabase)=>Promise<T>) {
  try {
    const {db,close}=connect(env)
    try {return await action(db)} finally {await close()}
  } catch {
    throw new RequestError(503,'HOOK_RETRY','Could not record the webhook delivery.')
  }
}
