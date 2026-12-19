import type { WorkspaceSettings } from '../../shared/schemas/organizations'
import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import { organizations, orgInvites, orgMembers } from '../db/schema'
import type { TaskTransaction } from '../db/authenticated-transaction'
import type { Organization } from '../../shared/schemas/organizations'

export function organizationRepository(tx: TaskTransaction, actor: string) {
  const fields = { id: organizations.id, name: organizations.name, ownerId: organizations.ownerId }
  return {
    audit:async(id:string,before:string)=>(await tx.execute<{seq:string;actor:string|null;resource:string;operation:string;target:string|null;at:string}>(sql`
      select seq::text, actor, resource, operation, target, occurred_at as at
      from public.workspace_audit a where org_id=${id}::uuid and a.seq < ${before}::bigint
      order by a.seq desc limit 50`)).rows,
    settings: async (id: string) => (await tx.select({ name: organizations.name, description: organizations.description })
      .from(organizations).where(eq(organizations.id, id)))[0],
    saveSettings: (id: string, input: WorkspaceSettings) => tx.update(organizations).set(input).where(eq(organizations.id, id)).returning({ id: organizations.id }),
    lock: (id: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}::text,1))`),
    list: () => tx.select(fields).from(organizations).orderBy(organizations.name, organizations.id),
    find: async (id: string) => (await tx.select(fields).from(organizations).where(eq(organizations.id, id)))[0],
    create: (org: Organization) => tx.insert(organizations).values({ ...org, ownerId: actor }).onConflictDoNothing(),
    people: (id: string) => tx.select({ id: orgMembers.id, userId: orgMembers.userId }).from(orgMembers).where(eq(orgMembers.orgId, id)).orderBy(orgMembers.userId),
    pending: (id: string) => tx.select({ digest: orgInvites.digest, email: orgInvites.email }).from(orgInvites)
      .where(and(eq(orgInvites.orgId, id), isNull(orgInvites.acceptedBy), gt(orgInvites.expiresAt, sql`now()`))).orderBy(orgInvites.email),
    lockIssuer: () => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${actor},2))`),
    recentIssues: async (id: string) => Number((await tx.execute<{ count: number }>(sql`select taskflow_org.recent_issues(${id}::uuid) as count`)).rows[0].count),
    issue: (id: string, email: string, digest: string) => tx.execute(sql`insert into ${orgInvites}(org_id,email,digest,expires_at)
      values(${id},${email},${digest},clock_timestamp()+interval '48 hours')`),
    revoke: (id: string, digest: string) => tx.delete(orgInvites).where(and(eq(orgInvites.orgId, id), eq(orgInvites.digest, digest), isNull(orgInvites.acceptedBy))),
    remove: (id: string, membership: string) => tx.delete(orgMembers).where(and(eq(orgMembers.orgId, id), eq(orgMembers.id, membership))).returning({ id: orgMembers.id }),
    redeem: async (digest: string, emails: string[], confirm: boolean) => (await tx.execute<{ result: Organization | null }>(sql`select taskflow_org.redeem(${digest},${JSON.stringify(emails)}::jsonb,${confirm}) as result`)).rows[0].result,
  }
}
