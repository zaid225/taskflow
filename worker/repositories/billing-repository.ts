import { and, eq, isNull, or, sql } from 'drizzle-orm'
import type { TaskTransaction } from '../db/authenticated-transaction'
import { organizationBilling as billing, orgProjects, projectWork } from '../db/schema'

import type {TaskDatabase} from '../db/client'
import type {Subscription} from '../services/razorpay'

export function recordCheck(db:TaskDatabase,mode:string,digest:string,sub:Subscription) {
  return db.execute(sql`select public.record_subscription_check(${mode},${sub.id},${digest},
    ${sub.status},${sub.paid_count}::integer,${sub.current_end}::bigint)`)
}

export function billingRepository(tx:TaskTransaction, orgId:string, mode:string, advanced=false) {
  const scope = and(eq(billing.orgId,orgId),eq(billing.mode,mode))
  return {
    read: async ():Promise<typeof billing.$inferSelect|undefined> => (await tx.select().from(billing).where(scope))[0],
    reserve: async (old?:string) => {
      const result = old
        ? await tx.update(billing).set({subscription:null,cancellation:null}).where(and(scope,eq(billing.subscription,old))).returning()
        : await tx.insert(billing).values({orgId,mode}).onConflictDoNothing().returning()
      return result.length===1
    },
    attach: async (subscription:string) => {
      const rows=await tx.update(billing).set({subscription})
        .where(and(scope,or(isNull(billing.subscription),eq(billing.subscription,subscription)))).returning()
      return rows.length===1
    },
    stopping: (subscription:string) => tx.update(billing).set({cancellation:new Date()})
      .where(and(scope,eq(billing.subscription,subscription))),
    report: async () => tx.select({
      id:orgProjects.id,name:orgProjects.name,
      tickets:sql<number>`count(${projectWork.id})::int`,
      completed:sql<number>`count(*) filter(where ${projectWork.status}='done')::int`,
      openPoints:sql<number>`coalesce(sum(${projectWork.points}) filter(where ${projectWork.status}<>'done'),0)::int`,
      unassigned:sql<number>`count(*) filter(where ${projectWork.assignee} is null and ${projectWork.status}<>'done')::int`,
    }).from(orgProjects).leftJoin(projectWork,and(eq(projectWork.projectId,orgProjects.id),eq(projectWork.kind,'ticket'),
      advanced?sql`${projectWork.stage} is distinct from 'cancelled'`:undefined))
      .where(eq(orgProjects.orgId,orgId)).groupBy(orgProjects.id).orderBy(orgProjects.name),
  }
}
