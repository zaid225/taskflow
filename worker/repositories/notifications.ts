import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { TaskTransaction } from '../db/authenticated-transaction'
import { alertPrefs, issueAlerts as alerts, issueSubscriptions as watches, orgProjects as projects, projectWork as items, pushDevices } from '../db/schema'
import type { AlertKind } from '../../shared/schemas/notifications'

export function notificationRepository(tx:TaskTransaction,org:string,actor:string) {
  const scope=and(eq(alerts.recipient,actor),eq(projects.orgId,org))
  const devices=and(eq(pushDevices.actor,actor),eq(pushDevices.org,org))
  return {
    history:(before?:string)=>tx.select({
      id:alerts.id,kind:alerts.kind,body:alerts.detail,createdAt:alerts.created,
      itemId:items.id,title:items.title,projectId:projects.id,project:projects.name,
      read:sql<boolean>`${alerts.seen} is not null`,
      following:sql<boolean>`exists(select from ${watches} where ${watches.item}=${alerts.item} and ${watches.actor}=${actor})`,
    }).from(alerts).innerJoin(items,eq(items.id,alerts.item)).innerJoin(projects,eq(projects.id,items.projectId))
      .where(and(scope,before?sql`(${alerts.created},${alerts.id}) < (
        select a.created,a.id from public.issue_alerts a join public.organization_work_items w on w.id=a.item
        join public.organization_projects p on p.id=w.project_id where p.org_id=${org} and a.id=${before} and a.recipient=${actor})`:undefined))
      .orderBy(desc(alerts.created),desc(alerts.id)).limit(50),
    read:(ids:string[])=>tx.update(alerts).set({seen:sql`coalesce(${alerts.seen},now())`})
      .where(and(eq(alerts.recipient,actor),inArray(alerts.id,ids),
        inArray(alerts.item,tx.select({id:items.id}).from(items).innerJoin(projects,eq(projects.id,items.projectId)).where(eq(projects.orgId,org)))))
      .returning({id:alerts.id}),
    settings:()=>tx.select().from(alertPrefs).where(and(eq(alertPrefs.org,org),eq(alertPrefs.actor,actor))),
    save:(muted:AlertKind[])=>tx.insert(alertPrefs).values({org,actor,muted})
      .onConflictDoUpdate({target:[alertPrefs.org,alertPrefs.actor],set:{muted}}),
    deviceCount:()=>tx.$count(pushDevices,devices),
    removeAll:()=>tx.delete(pushDevices).where(devices),
    devices:()=>tx.select({endpoint:pushDevices.endpoint}).from(pushDevices).where(devices).limit(11),
    register:(endpoint:string)=>tx.execute(sql`insert into public.push_devices(org,actor,endpoint)
      values (${org},${actor},${endpoint}) on conflict do nothing returning id`),
    remove:(endpoint:string)=>tx.delete(pushDevices).where(and(devices,eq(pushDevices.endpoint,endpoint))),
    lock:()=>tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${org+':'+actor},0))`),
  }
}
