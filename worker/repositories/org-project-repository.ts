import {and,eq,sql} from 'drizzle-orm'
import type {TaskTransaction} from '../db/authenticated-transaction'
import {orgProjects, projectEditors, projectWork} from '../db/schema'
import type {OrgProject,WorkItem} from '../../shared/schemas/project-work'
import type {TaskStatus} from '../../shared/schemas/tasks'

export function orgProjectRepository(tx:TaskTransaction,org:string) {
  const fields={id:orgProjects.id,name:orgProjects.name,status:orgProjects.status}
  const scope=eq(orgProjects.orgId,org)
  const project=(id:string)=>and(scope,eq(orgProjects.id,id))
  return {
    lock:()=>tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${org}::text,1))`),
    list:()=>tx.select(fields).from(orgProjects).where(scope).orderBy(orgProjects.name,orgProjects.id),
    find:async(id:string)=>(await tx.select(fields).from(orgProjects).where(project(id)))[0],
    create:(p:Pick<OrgProject,'id'|'name'>)=>tx.execute(sql`insert into ${orgProjects}(id,org_id,name) values(${p.id},${org},${p.name}) on conflict do nothing`),
    items:(id:string)=>tx.select({id:projectWork.id,kind:projectWork.kind,title:projectWork.title,status:projectWork.status}).from(projectWork).where(eq(projectWork.projectId,id)).orderBy(projectWork.title,projectWork.id),
    members:(id:string)=>tx.select({id:projectEditors.memberId}).from(projectEditors).where(eq(projectEditors.projectId,id)),
    grant:(id:string,member:string)=>tx.insert(projectEditors).values({projectId:id,memberId:member}).onConflictDoNothing(),
    revoke:(id:string,member:string)=>tx.delete(projectEditors).where(and(eq(projectEditors.projectId,id),eq(projectEditors.memberId,member))),
    add:(id:string,item:Omit<WorkItem,'status'>)=>tx.execute(sql`insert into ${projectWork}(id,project_id,kind,title) values(${item.id},${id},${item.kind},${item.title}) on conflict do nothing returning id`),
    update:(id:string,status:TaskStatus)=>tx.update(orgProjects).set({status}).where(project(id)),
    updateItem:(id:string,item:string,status:TaskStatus)=>tx.update(projectWork).set({status}).where(and(eq(projectWork.id,item),eq(projectWork.projectId,id))).returning({id:projectWork.id}),
  }
}
