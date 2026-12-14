import {storedStatus} from '../../shared/schemas/issue-workflow'
import {issueSubscriptions as watches} from '../db/schema'
import { workflowSettings, defaultSettings, type DocumentInput, type WorkflowSettings } from '../../shared/schemas/workspace-tools'
import type { WorkspaceSettings } from '../../shared/schemas/organizations'
import {and,eq,inArray,sql,getTableColumns,desc,ne} from 'drizzle-orm'
import type {TaskTransaction} from '../db/authenticated-transaction'
import {orgProjects, projectEditors, projectWork, projectRepos, ticketPlans, issueComments, inboxReceipts, workspaceDocuments as docs, workspaceRules} from '../db/schema'
import type {OrgProject,WorkItem,WorkChange,CommentInput} from '../../shared/schemas/project-work'
import type {TaskStatus} from '../../shared/schemas/tasks'

export function orgProjectRepository(tx:TaskTransaction,org:string,advanced=false) {
  const {stage,parentId,blockers,...core}=getTableColumns(projectWork)
  const workflow=advanced?{stage,parentId,blockers}:{
    stage:sql<null>`null`,parentId:sql<null>`null`,blockers:sql<string[]>`array[]::uuid[]`.mapWith(blockers),
  }
  const fields={id:orgProjects.id,name:orgProjects.name,status:orgProjects.status}
  const scope=eq(orgProjects.orgId,org)
  const project=(id:string)=>and(scope,eq(orgProjects.id,id))
  return {
    advanced,
    following:(actor:string,id:string)=>tx.select({item:watches.item}).from(watches)
      .innerJoin(projectWork,eq(watches.item,projectWork.id)).where(and(eq(watches.actor,actor),eq(projectWork.projectId,id))),
    subscribe:(actor:string,item:string,following:boolean)=>following
      ? tx.insert(watches).values({actor,item}).onConflictDoNothing()
      : tx.delete(watches).where(and(eq(watches.actor,actor),eq(watches.item,item))),
    documents:()=>tx.select({id:docs.id,title:docs.title,revision:docs.revision,updatedAt:docs.updatedAt})
      .from(docs).where(eq(docs.org,org)).orderBy(desc(docs.updatedAt)),
    document:async(id:string)=>(await tx.select().from(docs).where(and(eq(docs.org,org),eq(docs.id,id))))[0],
    saveDocument:async({id,title,body,revision}:DocumentInput)=>{
      if(!revision) {
        // Omit server-managed columns entirely for column-level INSERT grants.
        const result=await tx.execute(sql`insert into ${docs}(id,org_id,title,body)
          values(${id},${org},${title},${body}) on conflict do nothing returning id`)
        if(!result.rows.length) return []
        return tx.select().from(docs).where(and(eq(docs.org,org),eq(docs.id,id)))
      }
      return tx.update(docs).set({title,body,revision:revision+1,updatedAt:new Date()})
        .where(and(eq(docs.org,org),eq(docs.id,id),eq(docs.revision,revision))).returning()
    },
    rules:async()=>{
      const [row]=await tx.select().from(workspaceRules).where(eq(workspaceRules.org,org))
      return row?workflowSettings.parse(row.config):defaultSettings
    },
    setRules:(config:WorkflowSettings)=>tx.insert(workspaceRules).values({org,config})
      .onConflictDoUpdate({target:workspaceRules.org,set:{config}}),
    markRead:(actor:string,ids:string[])=>tx.insert(inboxReceipts)
      .values(ids.map(comment=>({actor,comment}))).onConflictDoNothing(),
    initializeLabels:(project:string,id:string,labels:string[])=>tx.update(projectWork).set({labels})
      .where(and(eq(projectWork.projectId,project),eq(projectWork.id,id))).returning({id:projectWork.id}),
    prioritize:(projectId:string,id:string,priority:WorkItem['priority'])=>tx.update(projectWork)
      .set({priority}).where(and(eq(projectWork.id,id),eq(projectWork.projectId,projectId))),
    item: async (projectId:string, id:string) => (await tx.select({id:projectWork.id}).from(projectWork)
      .where(and(eq(projectWork.projectId,projectId),eq(projectWork.id,id))))[0],
    comments: (item:string) => tx.select().from(issueComments)
      .where(eq(issueComments.itemId,item)).orderBy(issueComments.createdAt,issueComments.id),
    comment: async (item:string, id:string) => (await tx.select().from(issueComments)
      .where(and(eq(issueComments.itemId,item),eq(issueComments.id,id))))[0],
    post: (itemId:string,author:string,input:CommentInput) => tx.execute(sql`
      insert into ${issueComments} (id,item_id,author,body,parent)
      values (${input.id},${itemId},${author},${input.body},${input.parent})
      on conflict do nothing returning id`),
    settings: async (id: string) => (await tx.select({ name: orgProjects.name, description: orgProjects.description })
      .from(orgProjects).where(project(id)))[0],
    saveSettings: (id: string, input: WorkspaceSettings) => tx.update(orgProjects).set(input).where(project(id)).returning({ id: orgProjects.id }),
    repository: async (projectId: string) => (await tx.select().from(projectRepos)
      .where(eq(projectRepos.projectId, projectId)))[0]?.repository ?? null,
    connect: (projectId: string, repository: string | null) => repository
      ? tx.insert(projectRepos).values({ projectId, repository }).onConflictDoUpdate({ target: projectRepos.projectId, set: { repository } })
      : tx.delete(projectRepos).where(eq(projectRepos.projectId, projectId)),
    plans: (id: string) => tx.select().from(ticketPlans).where(eq(ticketPlans.projectId, id)),
    rollover: (id:string, source:string, target:string, tickets:string[]) =>
      tx.update(ticketPlans).set({sprint:target}).where(and(
        eq(ticketPlans.projectId,id),eq(ticketPlans.sprint,source),inArray(ticketPlans.ticket,tickets),
      )).returning({ticket:ticketPlans.ticket}),
    assign: (projectId: string, ticket: string, field: 'sprint' | 'epic', target: string | null) => {
      const patch = field === 'sprint' ? { sprint: target } : { epic: target }
      return tx.insert(ticketPlans).values({ projectId, ticket, ...patch })
        .onConflictDoUpdate({ target: ticketPlans.ticket, set: patch })
    },
    linkIssue: (projectId: string, ticket: string, source: string) => tx.insert(ticketPlans).values({ projectId, ticket, source }),
    lock:()=>tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${org}::text,1))`),
    list:()=>tx.select(fields).from(orgProjects).where(scope).orderBy(orgProjects.name,orgProjects.id),
    find:async(id:string)=>(await tx.select(fields).from(orgProjects).where(project(id)))[0],
    create:(p:Pick<OrgProject,'id'|'name'>)=>tx.execute(sql`insert into ${orgProjects}(id,org_id,name) values(${p.id},${org},${p.name}) on conflict do nothing`),
    inbox: (actor:string) => tx.select({
      following:advanced?sql<boolean>`exists(select 1 from ${watches} where ${watches.item}=${issueComments.itemId} and ${watches.actor}=${actor})`:sql<boolean>`false`,
      read:sql<boolean>`exists(select 1 from ${inboxReceipts} where ${inboxReceipts.comment}=${issueComments.id} and ${inboxReceipts.actor}=${actor})`,
      id:issueComments.id,body:issueComments.body,createdAt:issueComments.createdAt,
      itemId:projectWork.id,title:projectWork.title,projectId:orgProjects.id,project:orgProjects.name,
    }).from(issueComments).innerJoin(projectWork,eq(projectWork.id,issueComments.itemId))
      .innerJoin(orgProjects,eq(projectWork.projectId,orgProjects.id))
      .where(and(scope,ne(issueComments.author,actor)))
      .orderBy(desc(issueComments.createdAt),desc(issueComments.id)).limit(50),
    overview: () => tx.select({
      ...workflow,id:projectWork.id,title:projectWork.title,status:projectWork.status,priority:projectWork.priority,
      assignee:projectWork.assignee,dueDate:projectWork.dueDate,startDate:projectWork.startDate,kind:projectWork.kind,
      project:orgProjects.name,projectId:orgProjects.id,labels:projectWork.labels,
    }).from(projectWork).innerJoin(orgProjects,eq(projectWork.projectId,orgProjects.id))
      .where(scope).orderBy(projectWork.dueDate,projectWork.title).then(rows=>rows.map(({stage,...row})=>({...row,status:stage??row.status}))),
    items: (id:string) => tx.select({...core,...workflow,sprint:ticketPlans.sprint,epic:ticketPlans.epic})
      .from(projectWork).leftJoin(ticketPlans,and(eq(ticketPlans.ticket,projectWork.id),eq(ticketPlans.projectId,projectWork.projectId)))
      .where(eq(projectWork.projectId,id)).orderBy(projectWork.title,projectWork.id).then(rows=>rows.map(({stage,...row})=>({...row,status:stage??row.status}))),
    members:(id:string)=>tx.select({id:projectEditors.memberId}).from(projectEditors).where(eq(projectEditors.projectId,id)),
    grant:(id:string,member:string)=>tx.insert(projectEditors).values({projectId:id,memberId:member}).onConflictDoNothing(),
    revoke:(id:string,member:string)=>tx.delete(projectEditors).where(and(eq(projectEditors.projectId,id),eq(projectEditors.memberId,member))),
    add:(id:string,item:Pick<WorkItem,'id'|'kind'|'title'>)=>tx.execute(sql`insert into ${projectWork}(id,project_id,kind,title) values(${item.id},${id},${item.kind},${item.title}) on conflict do nothing returning id`),
    update:(id:string,status:TaskStatus)=>tx.update(orgProjects).set({status}).where(project(id)),
    updateItem: (id: string, item: string, change: WorkChange) => {
      const { revision,status, ...rest } = change
      const mapped=storedStatus(status)
      const values={...rest,status:mapped.status,...(advanced?{stage:mapped.stage}:{})}
      return tx.update(projectWork).set({...values, revision:sql`${projectWork.revision}+1`}).where(and(
        eq(projectWork.projectId,id), eq(projectWork.id,item),
        revision === undefined ? undefined : eq(projectWork.revision,revision),
      )).returning({id:projectWork.id})
    },
  }
}
