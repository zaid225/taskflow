import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { githubSyncActivity } from '../../shared/schemas/github-sync'
import { repositoryName } from '../../shared/schemas/project-work'
import type { TaskDatabase } from '../db/client'
import type { TaskTransaction } from '../db/authenticated-transaction'
import { githubProjectBindings } from '../db/schema'
import type { GithubRepository } from '../services/github-app'
import type { IssueDelivery } from '../services/github-deliveries'

export function enqueueIssueDelivery(db:TaskDatabase,delivery:IssueDelivery) {
  return db.execute(sql`select public.enqueue_github_issue_delivery(
    ${delivery.id}::uuid, ${delivery.digest}::text, ${delivery.installationId}::bigint,
    ${delivery.repositoryId}::bigint, ${delivery.issueNumber}::integer, ${delivery.action}::text
  )`)
}

export async function githubVerificationCutoff(db:TaskDatabase) {
  const result=await db.execute(sql`select clock_timestamp()::text as cutoff`)
  return z.string().parse(result.rows[0]?.cutoff)
}

export function unlinkInactiveGithubInstallation(db:TaskDatabase,installationId:number,cutoff:string) {
  return db.execute(sql`select public.unlink_inactive_github_installation(
    ${installationId}::bigint,${cutoff}::timestamptz
  )`)
}

export async function removedRepositoryCandidates(db:TaskDatabase,installationId:number,repositoryIds:number[]) {
  const result=await db.execute(sql`select * from public.github_removed_repository_candidates(
    ${installationId}::bigint,${'{'+repositoryIds.join(',')+'}'}::bigint[]
  )`)
  return z.array(z.object({id:z.uuid(),repository:repositoryName})).parse(result.rows)
}

export function unlinkRemovedRepositories(db:TaskDatabase,installationId:number,bindingIds:string[]) {
  return db.execute(sql`select public.unlink_removed_github_repositories(
    ${installationId}::bigint,${'{'+bindingIds.join(',')+'}'}::uuid[]
  )`)
}

export function projectGithubBinding(tx:TaskTransaction,projectId:string,ownerId:string) {
  const remove=()=>tx.delete(githubProjectBindings).where(eq(githubProjectBindings.projectId,projectId))
  return {
    read:async()=>(await tx.select({id:githubProjectBindings.id,repository:githubProjectBindings.repository})
      .from(githubProjectBindings).where(and(eq(githubProjectBindings.projectId,projectId),eq(githubProjectBindings.ownerId,ownerId))))[0]??null,
    activity:async()=>{
      const result=await tx.execute(sql`select delivery_id as id,issue_number as issue,action,state,
        to_char(received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "receivedAt"
        from public.recent_github_issue_activity(${projectId}::uuid)`)
      return z.array(githubSyncActivity).parse(result.rows)
    },
    remove,
    replace:async(binding:GithubRepository)=>{
      await remove()
      await tx.insert(githubProjectBindings).values({projectId,ownerId,...binding})
    },
  }
}

const row=z.object({
  delivery_id:z.uuid(),lease:z.uuid(),installation_id:z.coerce.number().int().positive(),
  repository_id:z.coerce.number().int().positive(),issue_number:z.int().positive(),
  binding_id:z.uuid().nullable(),project_id:z.uuid().nullable(),repository:z.string().nullable(),
  org_id:z.uuid().nullable(),owner_id:z.string().nullable(),
})
export type GithubJob=z.infer<typeof row>

export async function claimGithubJobs(db:TaskDatabase) {
  const result=await db.execute(sql`select * from public.claim_github_issue_deliveries()`)
  return z.array(row).parse(result.rows)
}

export async function lockGithubJob(tx:TaskTransaction,job:GithubJob){
  const result=await tx.execute(sql`select public.lock_github_issue_delivery(
    ${job.delivery_id}::uuid,${job.lease}::uuid,${job.binding_id}::uuid) as active`)
  return result.rows[0]?.active===true
}

export async function wasAutoClosed(tx:TaskTransaction,bindingId:string,ticket:string,revision:number){
  const result=await tx.execute(sql`select public.github_issue_was_auto_closed(
    ${bindingId}::uuid,${ticket}::uuid,${revision}::integer) as closed`)
  return result.rows[0]?.closed===true
}

export function finishGithubJob(db:TaskDatabase|TaskTransaction,job:GithubJob,
  outcome:'applied'|'ignored'|'conflict'|'retry',closed?:{ticket:string;revision:number}){
  return db.execute(sql`select public.finish_github_issue_delivery(${job.delivery_id}::uuid,${job.lease}::uuid,
    ${outcome}::text,${closed?job.binding_id:null}::uuid,${closed?.ticket??null}::uuid,${closed?.revision??null}::integer)`)
}
