import { contentSearchMaxPage, contentSearchPageSize, type ContentHits, type ContentSearchCategory, type ContentSearchInput } from '../../shared/schemas/workspace-tools'
import type { ViewUpdate, WorkspaceViewsQuery } from '../../shared/schemas/project-view'
import type { CommentReaction, IssuePageQuery } from '../../shared/schemas/project-work'
import { scheduleRepository } from './schedules'
import {storedStatus} from '../../shared/schemas/issue-workflow'
import {issueSubscriptions as watches} from '../db/schema'
import { workflowSettings, defaultSettings, type DocumentInput, type WorkflowSettings } from '../../shared/schemas/workspace-tools'
import type { WorkspaceSettings } from '../../shared/schemas/organizations'
import {and,or,eq,inArray,sql,getTableColumns,desc,ne} from 'drizzle-orm'
import type {TaskTransaction} from '../db/authenticated-transaction'
import {recordInput,type ProjectRecord,type InitiativeDirectory,type InitiativeDirectoryQuery} from '../../shared/schemas/project-record'
import {cycleScopeEvents,cycleCommitments,cycleClosures,teamManagers,teamNumbers,issueProjects,teamSpaces,issueEvents as events,projectRecords as records,documentHistory as history,projectViews,workspaceTeams as teams,orgProjects, projectEditors, projectWork, projectRepos, ticketPlans, issueComments, issueCommentReactions as reactions, inboxReceipts, workspaceDocuments as docs, workspaceRules} from '../db/schema'
import type {BulkIssues,OrgProject,WorkItem,WorkChange,CommentInput,PlanningDateChange} from '../../shared/schemas/project-work'
import type {TaskStatus} from '../../shared/schemas/tasks'

export function orgProjectRepository(tx:TaskTransaction,org:string,advanced=false,teamsEnabled=false,spacesEnabled=false,intakeEnabled=false) {
  const references=teamsEnabled?{
    ...(spacesEnabled?{issueKey:sql<string|null>`(select s.prefix||'-'||n.number from public.team_numbers n join public.team_spaces s on s.id=n.team where n.item=organization_work_items.id and s.org_id=${org})`}:{}),
    issueNumber:sql<number|null>`(select r.number from public.issue_references r where r.item=${projectWork.id} and r.org_id=${org})`,
    createdByMe:sql<boolean>`exists(select 1 from public.issue_references r where r.item=${projectWork.id} and r.org_id=${org} and r.creator=current_setting('taskflow.clerk_user_id',true))`,
  }:{issueNumber:sql<null>`null`,createdByMe:sql<boolean>`false`}
  const teamScope=eq(teams.orgId,org)
  const {triageAccepted,snoozedUntil,lane,duplicateOf,stage,parentId,blockers,...core}=getTableColumns(projectWork)
  // Expiry changes the query result on the next poll without a scheduled write.
  const workflow={...(intakeEnabled?{
    triageAccepted,
    snoozedUntil:sql<string|null>`case when ${snoozedUntil} > now() then ${snoozedUntil}::text end`,
  }:{}),...(spacesEnabled?{lane,duplicateOf}:{lane:sql<null>`null`,duplicateOf:sql<null>`null`}),...(advanced?{stage,parentId,blockers}:{
    stage:sql<null>`null`,parentId:sql<null>`null`,blockers:sql<string[]>`array[]::uuid[]`.mapWith(blockers),
  })}
  const fields={...(spacesEnabled?{team:sql<boolean>`exists(select from public.team_spaces s where s.id=${orgProjects.id})`}:{}),id:orgProjects.id,name:orgProjects.name,status:orgProjects.status}
  const scope=eq(orgProjects.orgId,org)
  const project=(id:string)=>and(scope,eq(orgProjects.id,id))
  return {
    teamsEnabled,spacesEnabled,intakeEnabled,
    managers:()=>tx.select({team:teamManagers.team,member:teamManagers.member}).from(teamManagers)
      .innerJoin(teamSpaces,eq(teamSpaces.id,teamManagers.team)).where(eq(teamSpaces.orgId,org)),
    replaceManagers:async(team:string,members:string[])=>{
      await tx.delete(teamManagers).where(eq(teamManagers.team,team))
      if(members.length)await tx.insert(teamManagers).values(members.map(member=>({team,member})))
    },
    delegatedRules:async(id:string,config:WorkflowSettings)=>
      (await tx.execute<{saved:boolean}>(sql`select taskflow_org.save_team_rules(${id},${JSON.stringify(config)}::jsonb) as saved`)).rows[0]?.saved,
    assignProject:async(issue:string,target:string|null)=>{
      await tx.delete(issueProjects).where(eq(issueProjects.issue,issue))
      if(target)await tx.insert(issueProjects).values({issue,project:target})
    },
    contributions:(id:string)=>tx.select({id:projectWork.id,title:projectWork.title,team:teamNumbers.team,name:orgProjects.name,
      status:projectWork.status,stage:projectWork.stage,key:sql<string>`${teamSpaces.prefix}||'-'||${teamNumbers.number}`})
      .from(issueProjects).innerJoin(teamNumbers,eq(teamNumbers.item,issueProjects.issue))
      .innerJoin(teamSpaces,eq(teamSpaces.id,teamNumbers.team))
      .innerJoin(projectWork,eq(projectWork.id,issueProjects.issue))
      .innerJoin(orgProjects,eq(orgProjects.id,teamNumbers.team))
      .where(and(scope,eq(issueProjects.project,id))).orderBy(orgProjects.name,teamNumbers.number)
      .then(rows=>rows.map(({stage,...row})=>({...row,status:stage??row.status}))),

    spaces:async()=>spacesEnabled?(await tx.execute<import('../../shared/schemas/organizations').Space>(sql`select * from taskflow_org.spaces(${org}) order by name`)).rows:null,
    preview:async(id:string)=>(await tx.execute(sql`select * from taskflow_org.team_preview(${org},${id})`)).rows,
    space:async(id:string)=>spacesEnabled?(await tx.select().from(teamSpaces).where(and(eq(teamSpaces.id,id),eq(teamSpaces.orgId,org))))[0]:undefined,
    routingTargets:(ids:string[])=>tx.select({id:teamSpaces.id}).from(teamSpaces)
      .where(and(eq(teamSpaces.orgId,org),inArray(teamSpaces.id,ids))),
    configs:()=>tx.select().from(teamSpaces).where(eq(teamSpaces.orgId,org)),
    setConfig:(id:string,config:WorkflowSettings)=>tx.update(teamSpaces).set({config}).where(and(eq(teamSpaces.id,id),eq(teamSpaces.orgId,org))),
    syncSpace:async(id:string,name:string,space:{prefix:string;private:boolean;guests:string[]},existing:boolean)=>{
      const visibility={private:Number(space.private),guests:space.guests}
      if(existing){
        await tx.update(orgProjects).set({name}).where(and(eq(orgProjects.orgId,org),eq(orgProjects.id,id)))
        await tx.update(teamSpaces).set(visibility).where(and(eq(teamSpaces.orgId,org),eq(teamSpaces.id,id)))
      }else{
        await tx.execute(sql`insert into public.organization_projects(id,org_id,name) values(${id},${org},${name})`)
        await tx.execute(sql`insert into public.team_spaces(id,org_id,prefix,private,guests) values(${id},${org},${space.prefix},${visibility.private},${sql.param(space.guests)}::uuid[])`)
      }
    },
    recent:(project:string)=>tx.select({
      id:events.id,item:events.item,changed:events.changed,at:events.at,before:events.before,after:events.after,
      mine:sql<boolean>`coalesce(${events.actor}=current_setting('taskflow.clerk_user_id',true),false)`,
    }).from(events).innerJoin(projectWork,eq(events.item,projectWork.id)).where(eq(projectWork.projectId,project))
      .orderBy(desc(events.at),desc(events.revision)).limit(50),
    throughput:async(project:string)=>{
      // One first observed completion per issue. Reopening doesn't count as extra throughput.
      const result=await tx.execute(sql`
        with finished as (
          select distinct on (e.item) e.item,e.at,e.points
          from public.issue_events e join public.organization_work_items w on w.id=e.item
          where w.project_id=${project} and e."after"='done' and e."before" is distinct from 'done'
          order by e.item,e.at,e.revision
        ), times as (
          select f.points, period.n, f.at-(select min(s.at) from public.issue_events s
            where s.item=f.item and s."after"='in_progress' and s."before" is distinct from 'in_progress' and s.at<=f.at) as elapsed
          from generate_series(0,7) as period(n)
          join finished f on f.at>=current_timestamp-(period.n+1)*interval '168 hours'
            and f.at<current_timestamp-period.n*interval '168 hours'
        )
        select period.n as offset_weeks, count(times.n)::int completed,coalesce(sum(points),0)::int points,
          count(elapsed)::int measured,round(avg(extract(epoch from elapsed))/3600,1)::float8 hours
        from generate_series(0,7) as period(n) left join times on times.n=period.n
        group by period.n order by period.n desc`)
      return result.rows.map(row=>({
        completed:Number(row.completed),points:Number(row.points),measured:Number(row.measured),
        hours:row.hours==null?null:Number(row.hours),
      }))
    },
    records:async(project:string)=>(await tx.select().from(records).where(eq(records.projectId,project))
      .orderBy(desc(records.updatedAt),records.id)).map(row=>recordInput.parse({...row.content,id:row.id,revision:row.revision})),
    workspaceInitiatives:({search,state,after,limit}:InitiativeDirectoryQuery)=>{
      const [afterDate,afterId]=after?.split(':')??[]
      const title=sql<string>`${records.content}->>'title'`
      const status=sql<InitiativeDirectory['items'][number]['state']>`${records.content}->>'state'`
      const date=sql<string|null>`${records.content}->>'date'`
      const orderDate=sql<string>`coalesce(${date},'9999-12-31')`
      const linked=(completed:boolean)=>sql<number>`(
        select count(*)::int
        from jsonb_array_elements_text(${records.content}->'tickets') as linked(id)
        join ${projectWork} on ${projectWork.id}=linked.id::uuid
        where ${projectWork.projectId}=${records.projectId} and ${projectWork.kind}='ticket'
          ${completed?sql`and ${projectWork.status}='done'`:sql.empty()}
      )`
      return tx.select({
        id:records.id,title,state:status,date,projectId:orgProjects.id,project:orgProjects.name,
        linked:linked(false),completed:linked(true),
      }).from(records).innerJoin(orgProjects,eq(orgProjects.id,records.projectId))
        .where(and(scope,sql`${records.content}->>'kind'='Initiative'`,
          state?eq(status,state):undefined,
          search?or(sql`strpos(lower(${title}),lower(${search}))>0`,
            sql`strpos(lower(${orgProjects.name}),lower(${search}))>0`):undefined,
          afterId?sql`(${orderDate},${records.id}) > (${afterDate},${afterId}::uuid)`:undefined,
        )).orderBy(orderDate,records.id).limit(limit+1)
    },
    saveRecord:(projectId:string,{id,revision,...content}:ProjectRecord)=>revision===0
      ? tx.insert(records).values({id,projectId,revision:1,content}).onConflictDoNothing().returning({id:records.id})
      : tx.update(records).set({revision:revision+1,content,updatedAt:new Date()}).where(and(
        eq(records.id,id),eq(records.projectId,projectId),eq(records.revision,revision),
        sql`${records.content}->>'kind' = ${content.kind}`,
      )).returning({id:records.id}),
    history:(id:string)=>tx.select().from(history).where(eq(history.document,id)).orderBy(desc(history.revision)).limit(20),
    views:(project:string)=>tx.select({id:projectViews.id,name:projectViews.name,layout:projectViews.layout})
      .from(projectViews).where(eq(projectViews.projectId,project)).orderBy(projectViews.name),
    workspaceViews:({search,after,limit}:WorkspaceViewsQuery)=>tx.select({
      id:projectViews.id,name:projectViews.name,projectId:orgProjects.id,project:orgProjects.name,
    }).from(projectViews).innerJoin(orgProjects,eq(orgProjects.id,projectViews.projectId))
      .where(and(scope,
        search?or(sql`strpos(lower(${orgProjects.name}),lower(${search})) > 0`,
          sql`strpos(lower(${projectViews.name}),lower(${search})) > 0`):undefined,
        after?sql`(${orgProjects.name},${orgProjects.id},${projectViews.name},${projectViews.id})
          > (${after.project},${after.projectId}::uuid,${after.name},${after.id}::uuid)`:undefined,
      )).orderBy(orgProjects.name,orgProjects.id,projectViews.name,projectViews.id).limit(limit+1),
    // Name the published fields explicitly so publishing also works before revision migration 0025.
    publish:(projectId:string,input:Pick<typeof projectViews.$inferInsert,'name'|'layout'>)=>
      tx.execute<{id:string}>(sql`insert into ${projectViews} (project_id,name,layout)
        values (${projectId},${input.name},${JSON.stringify(input.layout)}::jsonb) on conflict do nothing returning id`).then(result=>result.rows),
    sharedView:async(project:string,id:string,editable:boolean)=>(await tx.select({
      id:projectViews.id,name:projectViews.name,layout:projectViews.layout,...(editable?{revision:projectViews.revision}:{}),
    }).from(projectViews).where(and(eq(projectViews.projectId,project),eq(projectViews.id,id))))[0],
    viewRevision:async(project:string,id:string)=>(await tx.select({revision:projectViews.revision}).from(projectViews)
      .where(and(eq(projectViews.projectId,project),eq(projectViews.id,id))))[0]?.revision,
    viewNameTaken:async(project:string,id:string,name:string)=>!!(await tx.select({id:projectViews.id}).from(projectViews)
      .where(and(eq(projectViews.projectId,project),ne(projectViews.id,id),sql`lower(${projectViews.name})=lower(${name})`)).limit(1)).length,
    updateView:(project:string,id:string,{name,layout,revision}:ViewUpdate)=>tx.update(projectViews)
      .set({name,layout,revision:sql`${projectViews.revision}+1`}).where(and(
        eq(projectViews.projectId,project),eq(projectViews.id,id),eq(projectViews.revision,revision),
      )).returning({id:projectViews.id,name:projectViews.name,layout:projectViews.layout,revision:projectViews.revision}),
    removeView:(project:string,id:string)=>tx.delete(projectViews)
      .where(and(eq(projectViews.projectId,project),eq(projectViews.id,id))).returning({id:projectViews.id}),
    teams:()=>tx.select().from(teams).where(teamScope).orderBy(teams.name),
    deleteTeam:(id:string)=>tx.delete(teams).where(and(teamScope,eq(teams.id,id))),
    saveTeam:(name:string,members:string[],id?:string)=>id
      ? tx.update(teams).set({name,members,revision:sql`${teams.revision}+1`}).where(and(teamScope,eq(teams.id,id))).returning()
      : tx.insert(teams).values({name,members,orgId:org}).returning(),
    grantTeam:(projectId:string,members:string[])=>tx.insert(projectEditors)
      .values(members.map(memberId=>({projectId,memberId}))).onConflictDoNothing(),
    advanced,
    following:(actor:string,id:string)=>tx.select({item:watches.item}).from(watches)
      .innerJoin(projectWork,eq(watches.item,projectWork.id)).where(and(eq(watches.actor,actor),eq(projectWork.projectId,id))),
    subscribe:(actor:string,item:string,following:boolean)=>following
      ? tx.insert(watches).values({actor,item}).onConflictDoNothing()
      : tx.delete(watches).where(and(eq(watches.actor,actor),eq(watches.item,item))),
    async search({text,pagination}:ContentSearchInput):Promise<ContentHits>{
      const offset=((pagination?.page??1)-1)*contentSearchPageSize
      const more:ContentSearchCategory[]=[]
      async function read<T>(category:ContentSearchCategory, query:()=>PromiseLike<T[]>) {
        if(pagination && pagination.category!==category)return []
        const rows=await query()
        if(rows.length>contentSearchPageSize)more.push(category)
        return rows.slice(0,contentSearchPageSize)
      }
      const limit=pagination?.page===contentSearchMaxPage ? contentSearchPageSize : contentSearchPageSize+1
      // Literal matching keeps %, _ and backslashes searchable without wildcard expansion.
      const match=(column:typeof docs.body|typeof projectWork.description|typeof issueComments.body|typeof docs.title|typeof projectWork.title|typeof orgProjects.name)=>
        sql<number>`strpos(lower(${column}), lower(${text}::text))`
      const excerpt=(column:Parameters<typeof match>[0])=>
        sql<string>`substr(${column}, greatest(1, ${match(column)} - 36), 180)`
      const work={id:projectWork.id,projectId:projectWork.projectId,title:projectWork.title}
      const projects=await read('projects',()=>tx.select({id:orgProjects.id,title:orgProjects.name})
        .from(orgProjects).where(and(scope,sql`${match(orgProjects.name)} > 0`))
        .orderBy(orgProjects.name,orgProjects.id).limit(limit).offset(offset))
      const issueKey=sql<string|null>`coalesce(${references.issueKey??sql`null::text`}, 'TF-' || ${references.issueNumber}::text)`
      const workMatches=await read('work',()=>tx.select({...work,kind:projectWork.kind,issueKey})
        .from(projectWork).innerJoin(orgProjects,eq(projectWork.projectId,orgProjects.id))
        .where(and(scope,or(
          sql`${match(projectWork.title)} > 0`,
          sql`lower(${projectWork.id}::text) = lower(${text})`,
          sql`exists (select 1 from unnest(${projectWork.labels}) as label(value) where strpos(lower(label.value),lower(${text})) > 0)`,
          /^[a-z]+-\d+$/i.test(text)?sql`lower(${issueKey}) = lower(${text})`:undefined,
        ))).orderBy(projectWork.title,projectWork.id).limit(limit).offset(offset))
      const documents=await read('documents',()=>tx.select({id:docs.id,title:docs.title,excerpt:excerpt(docs.body)})
        .from(docs).where(and(eq(docs.org,org),or(sql`${match(docs.body)} > 0`,sql`${match(docs.title)} > 0`)))
        .orderBy(desc(docs.updatedAt),docs.id).limit(limit).offset(offset))
      const descriptions=await read('descriptions',()=>tx.select({...work,excerpt:excerpt(projectWork.description)})
        .from(projectWork).innerJoin(orgProjects,eq(projectWork.projectId,orgProjects.id))
        .where(and(scope,sql`${match(projectWork.description)} > 0`)).orderBy(projectWork.title,projectWork.id).limit(limit).offset(offset))
      const comments=await read('comments',()=>tx.select({...work,commentId:issueComments.id,excerpt:excerpt(issueComments.body)})
        .from(issueComments).innerJoin(projectWork,eq(projectWork.id,issueComments.itemId))
        .innerJoin(orgProjects,eq(projectWork.projectId,orgProjects.id))
        .where(and(scope,sql`${match(issueComments.body)} > 0`))
        .orderBy(desc(issueComments.createdAt),issueComments.id).limit(limit).offset(offset))
      return {projects,work:workMatches,documents,descriptions,comments,more}
    },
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
    rules:async(id?:string)=>{
      if(id && spacesEnabled){
        const [space]=await tx.select().from(teamSpaces).where(and(eq(teamSpaces.id,id),eq(teamSpaces.orgId,org)))
        if(space?.config)return workflowSettings.parse(space.config)
      }
      const [row]=await tx.select().from(workspaceRules).where(eq(workspaceRules.org,org))
      return row?workflowSettings.parse(row.config):defaultSettings
    },
    setRules:(config:WorkflowSettings)=>tx.insert(workspaceRules).values({org,config})
      .onConflictDoUpdate({target:workspaceRules.org,set:{config}}),
    markRead:(actor:string,ids:string[])=>tx.insert(inboxReceipts)
      .values(ids.map(comment=>({actor,comment}))).onConflictDoNothing(),
    initializeIssue:(project:string,id:string,labels:string[],description:string,backlog=false)=>tx.update(projectWork).set({labels,description,...(backlog?{stage:'backlog' as const}:{})})
      .where(and(eq(projectWork.projectId,project),eq(projectWork.id,id))).returning({id:projectWork.id}),
    prioritize:(projectId:string,id:string,priority:WorkItem['priority'],route=false)=>tx.update(projectWork)
      .set({priority,assignee:route?'owner':undefined}).where(and(eq(projectWork.id,id),eq(projectWork.projectId,projectId))),
    item: async (projectId:string, id:string) => (await tx.select({id:projectWork.id}).from(projectWork)
      .where(and(eq(projectWork.projectId,projectId),eq(projectWork.id,id))))[0],
    comments: (item:string) => tx.select().from(issueComments)
      .where(eq(issueComments.itemId,item)).orderBy(issueComments.createdAt,issueComments.id),
    commentReactions:(item:string,actor:string)=>tx.select({
      commentId:reactions.commentId,reaction:reactions.reaction,
      count:sql<number>`count(*)::int`,selected:sql<boolean>`bool_or(${reactions.actor} = ${actor})`,
    }).from(reactions).innerJoin(issueComments,eq(issueComments.id,reactions.commentId))
      .where(eq(issueComments.itemId,item)).groupBy(reactions.commentId,reactions.reaction),
    setReaction:(commentId:string,actor:string,input:CommentReaction)=>input.selected
      ? tx.insert(reactions).values({commentId,actor,reaction:input.reaction}).onConflictDoNothing()
      : tx.delete(reactions).where(and(eq(reactions.commentId,commentId),eq(reactions.actor,actor),eq(reactions.reaction,input.reaction))),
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
    cycleTimeline:(project:string)=>tx.select({
      id:cycleScopeEvents.id,ticket:cycleScopeEvents.ticket,title:cycleScopeEvents.title,
      fromCycle:cycleScopeEvents.fromCycle,toCycle:cycleScopeEvents.toCycle,rollover:cycleScopeEvents.rollover,at:cycleScopeEvents.at,
    }).from(cycleScopeEvents).where(eq(cycleScopeEvents.projectId,project))
      .orderBy(desc(cycleScopeEvents.at),desc(cycleScopeEvents.id)).limit(50),
    recordScopeChange:(project:string,tickets:string[],from:string|null,to:string|null,rollover:boolean)=>
      tx.execute(sql`insert into ${cycleScopeEvents} (project_id,ticket,title,from_cycle,to_cycle,rollover)
        select ${projectWork.projectId},${projectWork.id},${projectWork.title},${from}::uuid,${to}::uuid,${rollover}
        from ${projectWork} where ${projectWork.projectId}=${project}
          and ${projectWork.kind}='ticket' and ${inArray(projectWork.id,tickets)}`),
    captureCycle:(project:string,cycle:string)=>tx.execute(sql`
      insert into ${cycleCommitments} (cycle_id,project_id,tickets,points)
      select ${cycle},${project},coalesce(jsonb_agg(w.id),'[]'::jsonb),coalesce(sum(w.points),0)::int
      from public.project_ticket_plans p join public.organization_work_items w on w.id=p.ticket
      where p.project_id=${project} and p.sprint=${cycle} and w.project_id=${project} and w.kind='ticket'
      on conflict (cycle_id) do nothing`),
    cycleCommitment:async(project:string,cycle:string)=>(await tx.select({tickets:cycleCommitments.tickets,points:cycleCommitments.points})
      .from(cycleCommitments).where(and(eq(cycleCommitments.projectId,project),eq(cycleCommitments.cycleId,cycle))))[0],
    activeCycleScopes:async(project:string)=>{
      const result=await tx.execute<import('../../shared/schemas/project-work').CycleScope & {cycle:string}>(sql`
        select c.cycle_id as cycle, jsonb_array_length(c.tickets) as committed, c.points as "committedPoints",
          scope.added, jsonb_array_length(c.tickets)-scope.retained as removed
        from ${cycleCommitments} c
        join public.organization_work_items cycle on cycle.id=c.cycle_id and cycle.project_id=c.project_id
        cross join lateral (
          select (count(*) filter (where not jsonb_exists(c.tickets,p.ticket::text)))::int as added,
                 (count(*) filter (where jsonb_exists(c.tickets,p.ticket::text)))::int as retained
          from public.project_ticket_plans p join public.organization_work_items w on w.id=p.ticket
          where p.project_id=c.project_id and p.sprint=c.cycle_id and w.project_id=c.project_id and w.kind='ticket'
        ) scope
        where c.project_id=${project} and cycle.kind='sprint' and cycle.status='in_progress'`)
      return Object.fromEntries(result.rows.map(({cycle,...scope})=>[cycle,scope]))
    },
    cycleHistory:(project:string)=>tx.select().from(cycleClosures).where(eq(cycleClosures.projectId,project))
      .orderBy(desc(cycleClosures.closedAt),desc(cycleClosures.id)).limit(25)
      .then(rows=>rows.map(({id,source,target,closedAt,summary})=>({id,source,target,closedAt,...summary}))),
    recordCycle:({projectId,source,target,summary}:Pick<typeof cycleClosures.$inferInsert,'projectId'|'source'|'target'|'summary'>)=>
      tx.execute(sql`insert into ${cycleClosures} (project_id,source,target,summary)
        values (${projectId},${source},${target},${JSON.stringify(summary)}::jsonb)`),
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
    schedules:scheduleRepository(tx),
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
    overview: (actor:string) => tx.select({
      following:advanced?sql<boolean>`exists(select 1 from ${watches} where ${watches.item}=${projectWork.id} and ${watches.actor}=${actor})`:sql<null>`null`,
      lastComment:sql<string|null>`(select max(${issueComments.createdAt}) from ${issueComments}
        where ${issueComments.itemId}=${projectWork.id} and ${issueComments.author}=${actor})`,
      revision:projectWork.revision,...references,...workflow,id:projectWork.id,title:projectWork.title,status:projectWork.status,priority:projectWork.priority,
      assignee:projectWork.assignee,dueDate:projectWork.dueDate,startDate:projectWork.startDate,kind:projectWork.kind,
      project:orgProjects.name,projectId:orgProjects.id,labels:projectWork.labels,
      team:fields.team??sql<boolean>`false`,
      laneName:spacesEnabled?sql<string|null>`case when ${projectWork.lane} is not null then (
        select configured.value->>'name' from public.team_spaces s
        cross join lateral jsonb_array_elements(s.config->'lanes') as configured(value)
        where s.id=${projectWork.projectId} and configured.value->>'id'=${projectWork.lane}::text
        limit 1
      ) end`:sql<null>`null`,
    }).from(projectWork).innerJoin(orgProjects,eq(projectWork.projectId,orgProjects.id))
      .where(scope).orderBy(projectWork.dueDate,projectWork.title).then(rows=>rows.map(({stage,...row})=>({...row,status:stage??row.status,advanced}))),
    issuePage(projectId:string,{after,limit,search,status,priority}:IssuePageQuery){
      const stageValue=advanced?sql<string>`coalesce(${projectWork.stage}::text,${projectWork.status}::text)`:sql<string>`${projectWork.status}::text`
      const key=references.issueKey??sql<null>`null::text`
      const matches=search?sql`strpos(lower(${projectWork.title}),lower(${search})) > 0`:undefined
      return tx.select({
        id:projectWork.id,title:projectWork.title,priority:projectWork.priority,status:stageValue,issueKey:key,
      }).from(projectWork).where(and(
        eq(projectWork.projectId,projectId),eq(projectWork.kind,'ticket'),
        after?sql`${projectWork.id} > ${after}::uuid`:undefined,
        status?eq(stageValue,status):undefined,
        priority?eq(projectWork.priority,priority):undefined,
        matches && spacesEnabled && /^[a-z][a-z0-9]*-\d+$/i.test(search??'')
          ? or(matches,sql`upper(${key})=upper(${search})`):matches,
      )).orderBy(projectWork.id).limit(limit+1)
    },
    items: (id:string,itemId?:string) => tx.select({...core,...references,...workflow,
      ...(spacesEnabled?{linkedProject:sql<string|null>`(select ip.project from public.issue_projects ip where ip.issue=${projectWork.id})`}:{}),sprint:ticketPlans.sprint,epic:ticketPlans.epic})
      .from(projectWork).leftJoin(ticketPlans,and(eq(ticketPlans.ticket,projectWork.id),eq(ticketPlans.projectId,projectWork.projectId)))
      .where(and(eq(projectWork.projectId,id),itemId?eq(projectWork.id,itemId):undefined)).orderBy(projectWork.title,projectWork.id).then(rows=>rows.map(({stage,...row})=>({...row,status:stage??row.status}))),
    members:(id:string)=>tx.select({id:projectEditors.memberId}).from(projectEditors).where(eq(projectEditors.projectId,id)),
    grant:(id:string,member:string)=>tx.insert(projectEditors).values({projectId:id,memberId:member}).onConflictDoNothing(),
    revoke:(id:string,member:string)=>tx.delete(projectEditors).where(and(eq(projectEditors.projectId,id),eq(projectEditors.memberId,member))),
    add:(id:string,item:Pick<WorkItem,'id'|'kind'|'title'>)=>tx.execute(sql`insert into ${projectWork}(id,project_id,kind,title) values(${item.id},${id},${item.kind},${item.title}) on conflict do nothing returning id`),
    update:(id:string,status:TaskStatus)=>tx.update(orgProjects).set({status}).where(project(id)),
    markDuplicate:(projectId:string,id:string,revision:number,target:string)=>tx.update(projectWork)
      .set({...storedStatus('cancelled'),duplicateOf:target,lane:null,revision:revision+1})
      .where(and(eq(projectWork.projectId,projectId),eq(projectWork.id,id),eq(projectWork.revision,revision)))
      .returning({id:projectWork.id}),
    updateTickets: (projectId:string,{items,change}:BulkIssues) => {
      if ('triage' in change) {
        const until=change.triage==='snooze' ? sql`now() + interval '24 hours'` : null
        return tx.update(projectWork).set({
          triageAccepted:change.triage==='accept',snoozedUntil:until,
          revision:sql`${projectWork.revision}+1`,
        }).where(and(eq(projectWork.projectId,projectId),eq(projectWork.kind,'ticket'),
          sql`${projectWork.assignee} is null and ${projectWork.status} <> 'done' and ${stage} is distinct from 'cancelled'`,
          or(...items.map(row=>and(eq(projectWork.id,row.id),eq(projectWork.revision,row.revision))))))
          .returning({id:projectWork.id})
      }
      const values='status' in change
        ? advanced ? {...storedStatus(change.status),...(spacesEnabled?{lane:change.lane??null,...(change.status!=='cancelled'?{duplicateOf:null}:{})}:{})} : {status:storedStatus(change.status).status}
        : change
      return tx.update(projectWork).set({...values,revision:sql`${projectWork.revision}+1`})
        .where(and(eq(projectWork.projectId,projectId),eq(projectWork.kind,'ticket'),
          or(...items.map(row=>and(eq(projectWork.id,row.id),eq(projectWork.revision,row.revision))))))
        .returning({id:projectWork.id})
    },
    reschedule:(projectId:string,item:string,{revision,startDate,dueDate}:PlanningDateChange)=>tx.update(projectWork)
      .set({startDate,dueDate,revision:sql`${projectWork.revision}+1`})
      .where(and(eq(projectWork.projectId,projectId),eq(projectWork.id,item),
        inArray(projectWork.kind,['sprint','epic']),eq(projectWork.revision,revision)))
      .returning({id:projectWork.id}),
    updateItem: (id: string, item: string, change: WorkChange) => {
      const { revision,status,lane, ...rest } = change
      const mapped=storedStatus(status)
      const values={...rest,...(spacesEnabled?{lane:lane??null,...(status!=='cancelled'?{duplicateOf:null}:{})}:{}),status:mapped.status,...(advanced?{stage:mapped.stage}:{})}
      return tx.update(projectWork).set({...values, revision:sql`${projectWork.revision}+1`}).where(and(
        eq(projectWork.projectId,id), eq(projectWork.id,item),
        revision === undefined ? undefined : eq(projectWork.revision,revision),
      )).returning({id:projectWork.id})
    },
  }
}
