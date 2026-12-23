import type { InitiativeDirectory, InitiativeDirectoryQuery } from '../../shared/schemas/project-record'
import type { ViewUpdate, WorkspaceViewsQuery } from '../../shared/schemas/project-view'
import type { ScheduleInput } from '../../shared/schemas/schedules'
import { completionBlocked, validRelations, extraStatus } from '../../shared/schemas/issue-workflow'
import { matchRoute, matchingRule, type DocumentInput, type WorkflowSettings } from '../../shared/schemas/workspace-tools'
import type { TeamAction, WorkspaceSettings } from '../../shared/schemas/organizations'
import type {orgProjectRepository} from '../repositories/org-project-repository'
import type {organizationRepository} from '../repositories/organization-repository'
import type {CommentReaction,IssuePageQuery,BulkIssues,OrgProject,Rollover,WorkItem,WorkChange,CommentInput,PlanningDateChange} from '../../shared/schemas/project-work'
import type {TaskStatus} from '../../shared/schemas/tasks'
import {RequestError} from '../lib/api-error'

export function orgProjectService(repo:ReturnType<typeof orgProjectRepository>, directory:ReturnType<typeof organizationRepository>, actor:string, org:string, cycleHistoryEnabled=false, cycleCommitmentsEnabled=false, cycleTimelineEnabled=false) {
  const missing=()=>new RequestError(404,'NOT_FOUND','Project or work item unavailable.')
  const conflict=()=>new RequestError(409,'CONFLICT','The creation request conflicts with an existing record.')
  async function access(id?:string, ownerOnly=false) {
    const workspace=await directory.find(org)
    if (!workspace || (id && !await repo.find(id))) throw missing()
    if (ownerOnly && workspace.ownerId!==actor) throw new RequestError(403,'OWNER_REQUIRED','Only the workspace owner can manage projects.')
    return workspace.ownerId===actor
  }
  async function createFromIssue(id:string,repository:string,number:number,title:string) {
      const source = repository + '/issues/' + number
      const existing = (await repo.plans(id)).find(row => row.source?.toLowerCase() === source.toLowerCase())
      if (existing) return existing.ticket
      const ticket = crypto.randomUUID()
      const summary = ('#' + number + ' ' + title).slice(0,160)
      await repo.add(id, { id: ticket, kind: 'ticket', title: summary })
      await applyRule(id,ticket,summary)
      await repo.linkIssue(id, ticket, source)
      return ticket
  }
  async function validateLane(id:string,change:{status:WorkItem['status'];lane?:string}){
    if(!change.lane)return
    if(!repo.spacesEnabled || !(await repo.rules(id)).lanes?.some(l=>l.id===change.lane&&l.base===change.status))
      throw new RequestError(409,'INVALID_LANE','This status is unavailable. Refresh the team workflow.')
  }
  async function authorize(id: string, write: boolean) {
    await access(id, write)
  }
  // Check the final batch state inside the transaction so related tickets can close together.
  async function checkCompletion(id:string,selected:string[]){
    if(repo.advanced && (await repo.rules(id)).requireResolved &&
      completionBlocked(await repo.items(id),new Set(selected)))
      throw new RequestError(409,'OPEN_DEPENDENCIES','Complete all blockers and unfinished sub-issues first.')
  }
  async function applyRule(project:string,id:string,title:string) {
    const rule=matchingRule(await repo.rules(project),title)
    if(rule) {
      await repo.prioritize(project,id,rule.priority,rule.routeToOwner)
    }
  }
  // Only expose rules that the caller can use. Guest previews never grant write access.
  async function eligibleRules(settings:WorkflowSettings) {
    if(!settings.routes?.length)return settings
    const targets=await repo.routingTargets(settings.routes.map(rule=>rule.destination))
    const writable=new Set(targets.map(team=>team.id))
    return {...settings,routes:settings.routes.filter(r=>writable.has(r.destination))}
  }
  function withoutRoutes(settings:WorkflowSettings) {
    const result={...settings}
    delete result.routes
    return result
  }
  async function validateAssignee(id:string,change:WorkChange|BulkIssues['change']) {
      if ('assignee' in change && change.assignee && change.assignee !== 'owner' &&
          !(await repo.members(id)).some(m => m.id === change.assignee)) {
        throw new RequestError(400,'INVALID_ASSIGNEE','Choose a current project editor.')
      }
  }
  const stale=()=>new RequestError(409,'STALE_VERSION','Someone saved a newer version. Copy your changes before reloading.')
  return {
    authorize,
    async schedules(id:string){
      await authorize(id,true)
      return repo.schedules.list(id)
    },
    async schedule(id:string,input:ScheduleInput){
      await repo.lock()
      await authorize(id,true)
      const rows=await repo.schedules.list(id)
      if(rows.length>=12 || !(await repo.schedules.insert(id,actor,input)).length)
        throw new RequestError(409,'SCHEDULE_LIMIT','Use up to 12 schedules and one cycle series per project. Refresh to check existing schedules.')
    },
    async stopSchedule(id:string,key:string){
      await repo.lock()
      await authorize(id,true)
      if(!(await repo.schedules.remove(id,key)).length)throw missing()
    },
    async workspaceViews(filters:WorkspaceViewsQuery){
      await access()
      if(!repo.teamsEnabled)return null
      const rows=await repo.workspaceViews(filters)
      const {limit}=filters
      return {items:rows.slice(0,limit),next:rows.length>limit?rows[limit-1]:null}
    },
    async sharedView(project:string,id:string,editable=false){
      if(!repo.teamsEnabled)throw missing()
      await access(project)
      const view=await repo.sharedView(project,id,editable)
      if(!view)throw missing()
      return view
    },
    async updateView(project:string,id:string,input:ViewUpdate){
      if(!repo.teamsEnabled)throw missing()
      await repo.lock()
      await access(project,true)
      const revision=await repo.viewRevision(project,id)
      if(revision===undefined)throw missing()
      if(revision!==input.revision)throw stale()
      if(await repo.viewNameTaken(project,id,input.name))
        throw new RequestError(409,'VIEW_NAME','Choose another view name.')
      const [saved]=await repo.updateView(project,id,input)
      if(!saved)throw stale()
      return saved
    },
    async publish(project:string,input:Omit<import('../../shared/schemas/project-view').ProjectView,'id'>){
      if(!repo.teamsEnabled)throw missing()
      await repo.lock()
      await access(project,true)
      if((await repo.views(project)).length>=12)throw new RequestError(409,'VIEW_LIMIT','Remove an existing shared view first.')
      if(!(await repo.publish(project,input)).length)throw new RequestError(409,'VIEW_NAME','Choose another view name.')
    },
    async removeView(project:string,id:string){
      if(!repo.teamsEnabled)throw missing()
      await access(project,true)
      if(!(await repo.removeView(project,id)).length)throw missing()
    },
    async spaces(){await access();return repo.spaces()},
    async preview(id:string){
      if(!(await this.spaces())?.some(s=>s.id===id))throw missing()
      return repo.preview(id)
    },
    async teams(){
      await access(undefined,true)
      if(!repo.teamsEnabled) return null
      const active=new Set((await directory.people(org)).map(m=>m.id))
      const configs=new Map((repo.spacesEnabled?await repo.configs():[]).map(c=>[c.id,c]))
      const managers=repo.spacesEnabled?await repo.managers():[]
      return (await repo.teams()).map(({id,name,members,revision})=>{
        const c=configs.get(id)
        return {id,name,revision,members:members.filter(id=>active.has(id)),
          space:c?{managers:managers.filter(m=>m.team===id).map(m=>m.member),prefix:c.prefix,private:!!c.private,guests:c.guests.filter(m=>active.has(m))}:undefined}
      })
    },
    async manageTeam(input:TeamAction){
      if(!repo.teamsEnabled) throw missing()
      await repo.lock()
      await access(input.action==='grant'?input.project:undefined,true)
      const teams=await repo.teams()
      const target=input.action==='save'?input.existing:input
      const team=teams.find(t=>t.id===target?.id)
      if(target && team?.revision!==target.revision) throw stale()
      const current=team && await repo.space(team.id)
      if((current && input.action==='delete') || (input.action==='grant' && await repo.space(input.project)))throw conflict()
      if(input.action==='delete') return void await repo.deleteTeam(input.id)
      const active=new Set((await directory.people(org)).map(m=>m.id))
      if(input.action==='grant'){
        const ids=team!.members.filter(id=>active.has(id))
        if(!ids.length) throw missing()
        await repo.grantTeam(input.project,ids)
        return
      }
      if(input.members.some(id=>!active.has(id))) throw missing()
      if(teams.some(t=>t.id!==team?.id && t.name.toLowerCase()===input.name.toLowerCase()))
        throw new RequestError(409,'DUPLICATE_TEAM','This team name is already in use.')
      const space=input.space
      if(current && current.prefix!==space?.prefix)throw conflict()
      if(space){
        if(space.managers?.some(m=>!input.members.includes(m)))throw missing()
        if(!repo.spacesEnabled || space.guests.some(g=>!active.has(g)||input.members.includes(g)))throw missing()
        if((await repo.configs()).some(c=>c.prefix===space.prefix&&c.id!==team?.id))
          throw new RequestError(409,'PREFIX_TAKEN','Choose another team prefix.')
      }
      const [saved]=await repo.saveTeam(input.name,input.members,team?.id)
      if(space){
        await repo.syncSpace(saved.id,input.name,space,!!current)
        if(input.members.length)await repo.grantTeam(saved.id,input.members)
        if(space.managers)await repo.replaceManagers(saved.id,space.managers)
      }
    },
    async activity(id:string){
      if(!repo.teamsEnabled)throw missing()
      await access(id)
      const weeks=await repo.throughput(id)
      return {metrics:weeks[weeks.length-1],weeks,recent:await repo.recent(id)}
    },
    async history(id:string){
      await access()
      if(!await repo.document(id))throw missing()
      return repo.teamsEnabled?repo.history(id):null
    },
    async records(id:string){
      if(!repo.teamsEnabled)throw missing()
      await access(id)
      return repo.records(id)
    },
    async workspaceInitiatives(input:InitiativeDirectoryQuery):Promise<InitiativeDirectory>{
      await access()
      if(!repo.teamsEnabled)throw missing()
      const rows=await repo.workspaceInitiatives(input)
      const page=rows.slice(0,input.limit)
      const last=page[page.length-1]
      return {
        items:page,
        next:rows.length>input.limit&&last?(last.date??'9999-12-31')+':'+last.id:null,
      }
    },
    async saveRecord(id:string,input:import('../../shared/schemas/project-record').ProjectRecord){
      if(!repo.teamsEnabled)throw missing()
      await repo.lock()
      await access(id,input.kind==='Leadership')
      if(input.kind==='Leadership' && !input.revision && (await repo.records(id)).some(r=>r.kind==='Leadership'))throw stale()
      if(input.lead)await validateAssignee(id,{assignee:input.lead})
      const issues=new Set((await repo.items(id)).filter(i=>i.kind==='ticket').map(i=>i.id))
      if(input.tickets.some(ticket=>!issues.has(ticket)))throw missing()
      if(!(await repo.saveRecord(id,input)).length)throw stale()
    },
    async search(input:import('../../shared/schemas/workspace-tools').ContentSearchInput){
      await access()
      return repo.search(input)
    },
    async documents(){await access(); return repo.documents()},
    async document(id:string){
      await access()
      const row=await repo.document(id)
      if(!row) throw missing()
      return row
    },
    async saveDocument(input:DocumentInput){
      await repo.lock()
      await access()
      const [saved]=await repo.saveDocument(input)
      if(!saved) throw stale()
      return saved
    },
    async rules(id?:string){
      const owner=await access(id)
      if(id&&!await repo.space(id))throw missing()
      const settings=await repo.rules(id)
      return owner?settings:withoutRoutes(settings)
    },
    async setRules(input:WorkflowSettings,id?:string){
      await repo.lock()
      const owner=await access(id,!id)
      if(!owner && (!repo.spacesEnabled||!(await repo.managers()).some(m=>m.team===id)))
        throw new RequestError(403,'TEAM_MANAGER_REQUIRED','Only a workflow manager can edit team rules.')
      if(id&&!await repo.space(id))throw missing()
      const current=await repo.rules(id)
      if(current.revision!==input.revision) throw stale()
      if(input.routes){
        if(!owner||!id)throw new RequestError(403,'ROUTING_OWNER','Only workspace owners can configure team routing.')
        if(input.routes.some(r=>r.destination===id)||(await eligibleRules(input)).routes?.length!==input.routes.length)
          throw new RequestError(400,'INVALID_DESTINATION','Select another team in this workspace.')
      }
      if(input.lanes?.length&&!id)throw missing()
      if(id){
        const previous=current.lanes??[]
        const removed=new Set(previous.filter(l=>!input.lanes?.some(n=>n.id===l.id&&n.base===l.base)).map(l=>l.id))
        if(removed.size&&(await repo.items(id)).some(i=>i.lane&&removed.has(i.lane)))
          throw new RequestError(409,'LANE_USED','Move issues out of this status before removing it or changing its category.')
      }
      // Older clients and delegated managers cannot accidentally erase owner rules.
      const next={...(current.routes?{routes:current.routes}:{}),...input,revision:input.revision+1}
      if(id&&!owner){
        if(!await repo.delegatedRules(id,next))throw missing()
      }else if(id)await repo.setConfig(id,next)
      else await repo.setRules(next)
      return owner?next:withoutRoutes(next)
    },
    async markRead(ids:string[]){
      await access()
      const visible=new Set((await repo.inbox(actor)).map(row=>row.id))
      if(ids.some(id=>!visible.has(id))) throw missing()
      await repo.markRead(actor,ids)
    },
    async comments(id:string,item:string,includeReactions=false) {
      await access(id)
      if (!await repo.item(id,item)) throw missing()
      const comments=await repo.comments(item)
      if(!includeReactions||!comments.length)return comments
      const byComment=new Map<string,{reaction:string;count:number;selected:boolean}[]>()
      for(const {commentId,...reaction} of await repo.commentReactions(item,actor)){
        const group=byComment.get(commentId)??[]
        group.push(reaction)
        byComment.set(commentId,group)
      }
      return comments.map(comment=>({...comment,reactions:byComment.get(comment.id)??[]}))
    },
    async react(id:string,item:string,comment:string,input:CommentReaction) {
      await access(id)
      if(!await repo.item(id,item)||!await repo.comment(item,comment))throw missing()
      await repo.setReaction(comment,actor,input)
    },
    async post(id:string,item:string,input:CommentInput) {
      await repo.lock()
      await access(id)
      if (!await repo.item(id,item)) throw missing()
      if (input.parent) {
        const parent = await repo.comment(item,input.parent)
        if (!parent || parent.parent) throw missing()
      }
      if (!(await repo.post(item,actor,input)).rows.length) {
        const existing = await repo.comment(item,input.id)
        if (!existing || existing.author!==actor || existing.body!==input.body || existing.parent!==input.parent) throw conflict()
      }
    },
    async settings(id: string) {
      await authorize(id, false)
      return repo.settings(id)
    },
    async saveSettings(id: string, input: WorkspaceSettings) {
      await authorize(id, true)
      if(await repo.space(id))throw conflict()
      if (!(await repo.saveSettings(id, input)).length) throw new RequestError(404, 'NOT_FOUND', 'Settings unavailable.')
    },
    async planning(id: string) {
      await access(id)
      return { repository: await repo.repository(id), tickets: await repo.plans(id),
        ...(cycleHistoryEnabled?{cycleHistory:await repo.cycleHistory(id)}:{}),
        ...(cycleCommitmentsEnabled?{cycleScopes:await repo.activeCycleScopes(id)}:{}),
        ...(cycleTimelineEnabled?{cycleTimeline:await repo.cycleTimeline(id)}:{}) }
    },
    async connect(id: string, repository: string | null) {
      await repo.lock()
      await access(id, true)
      await repo.connect(id, repository?.toLowerCase() ?? null)
    },
    async duplicate(id:string,item:string,target:string,revision:number){
      if(!repo.spacesEnabled)throw missing()
      await repo.lock()
      await access(id)
      const rows=(await repo.items(id)).filter(i=>i.kind==='ticket')
      const current=rows.find(i=>i.id===item)
      const original=rows.find(i=>i.id===target)
      if(!original||!current)throw missing()
      if(item===target||original.status==='cancelled'||current.assignee||current.status==='cancelled'||current.status==='done'||
        rows.some(i=>i.duplicateOf===item))throw conflict()
      if(!(await repo.markDuplicate(id,item,revision,target)).length)throw stale()
    },
    async rollover(id:string,{source,target,tickets,closeRevision}:Rollover) {
      await repo.lock()
      await access(id)
      const items=await repo.items(id)
      const destination=items.find(i=>i.id===target && i.kind==='sprint')
      const cycle=items.find(i=>i.id===source && i.kind==='sprint')
      if(!destination||!cycle)throw missing()
      const assigned=items.filter(i=>i.kind==='ticket'&&i.sprint===source)
      const eligible=new Set(assigned.filter(i=>i.status!=='done'&&i.status!=='cancelled').map(i=>i.id))
      if(destination.status==='done'||destination.status==='cancelled'||tickets.some(ticket=>!eligible.has(ticket)))throw stale()
      if(closeRevision){
        if(cycle.status==='done'||cycle.status==='cancelled'||eligible.size!==tickets.length||
          !(await repo.updateItem(id,source,{revision:closeRevision,status:'done'})).length)throw stale()
      }
      if(tickets.length){
        const moved=await repo.rollover(id,source,target,tickets)
        if(moved.length!==tickets.length)throw stale()
        if(cycleTimelineEnabled)await repo.recordScopeChange(id,tickets,source,target,true)
      }
      if(closeRevision&&cycleHistoryEnabled){
        const completed=assigned.filter(i=>i.status==='done')
        const cancelled=assigned.filter(i=>i.status==='cancelled')
        const points=(rows:WorkItem[])=>rows.reduce((sum,item)=>sum+(item.points??0),0)
        const baseline=cycleCommitmentsEnabled?await repo.cycleCommitment(id,source):undefined
        const original=new Set(baseline?.tickets)
        const current=new Set(assigned.map(item=>item.id))
        const scope=baseline?{committed:original.size,committedPoints:baseline.points,
          added:[...current].filter(ticket=>!original.has(ticket)).length,
          removed:[...original].filter(ticket=>!current.has(ticket)).length}:undefined
        await repo.recordCycle({projectId:id,source,target,summary:{
          title:cycle.title,targetTitle:destination.title,
          completed:completed.length,moved:tickets.length,cancelled:cancelled.length,
          completedPoints:points(completed),movedPoints:points(assigned.filter(i=>eligible.has(i.id))),
          cancelledPoints:points(cancelled),scope,
        }})
      }
    },
    async assign(id: string, ticket: string, field: 'sprint' | 'epic', target: string | null) {
      await repo.lock()
      await access(id)
      const items = await repo.items(id)
      const current=items.find(i=>i.id===ticket&&i.kind==='ticket')
      if(!current)throw missing()
      if (target && !items.some(i => i.id === target && i.kind === field)) throw missing()
      await repo.assign(id, ticket, field, target)
      const previous=current.sprint??null
      if(cycleTimelineEnabled&&field==='sprint'&&previous!==target)
        await repo.recordScopeChange(id,[ticket],previous,target,false)
    },
    async importIssue(id: string, repository: string, number: number, title: string) {
      await repo.lock()
      await access(id)
      if (await repo.repository(id) !== repository) throw conflict()
      return createFromIssue(id,repository,number,title)
    },
    async importAuthorizedIssue(id:string,issue:{repository:string;number:number;title:string}) {
      await repo.lock()
      await access(id,true)
      return createFromIssue(id,issue.repository,issue.number,issue.title)
    },
    async inbox(){await access();return repo.inbox(actor)},
    async overview(){await access();return repo.overview(actor)},
    async list(){await access();return repo.list()},
    async create(p:Pick<OrgProject,'id'|'name'>){
      await repo.lock();await access(undefined,true);await repo.create(p)
      const saved=await repo.find(p.id)
      if(!saved || saved.name!==p.name) throw conflict()
      return saved
    },
    async checkItem(id:string,item:string){
      await access(id)
      if(!await repo.item(id,item)) throw missing()
    },
    async subscribe(id:string,item:string,following:boolean){
      if(!repo.advanced) throw missing()
      await repo.lock()
      await access(id)
      if(!await repo.item(id,item)) throw missing()
      await repo.subscribe(actor,item,following)
    },
    async linkedIssue(id:string,source:string){
      await access(id,true)
      const linked=(await repo.plans(id)).find(row=>row.source?.toLowerCase()===source.toLowerCase())
      if(!linked)throw missing()
      const item=(await repo.items(id)).find(row=>row.id===linked.ticket&&row.kind==='ticket')
      if(!item)throw missing()
      return {ticket:item.id,revision:item.revision,status:item.status}
    },
    async issuePage(project:string,filters:IssuePageQuery){
      await access(project)
      const {limit}=filters
      const rows=await repo.issuePage(project,filters)
      return {items:rows.slice(0,limit),next:rows.length>limit?rows[limit-1].id:null}
    },
    async projectItems(id:string) {
      await access(id)
      return repo.items(id)
    },
    async details(id:string){
      const owner=await access(id)
      const team=!!await repo.space(id)
      const manageRules=team&&(owner||(await repo.managers()).some(m=>m.team===id))
      const contributions=repo.spacesEnabled&&!team?await repo.contributions(id):undefined
      return {team,manageRules,contributions,views:repo.teamsEnabled?await repo.views(id):undefined,advanced:repo.advanced,following:repo.advanced?(await repo.following(actor,id)).map(r=>r.item):[],rules:await eligibleRules(await repo.rules(id)),items:await repo.items(id),members:(await repo.members(id)).map(m=>m.id)}
    },
    async update(id:string,status:TaskStatus){await repo.lock();await access(id,true);await repo.update(id,status)},
    async membership(id:string,member:string,grant:boolean){
      await repo.lock();await access(id,true)
      if(await repo.space(id))throw conflict()
      if (!(await directory.people(org)).some(m=>m.id===member)) throw missing()
      if(grant) await repo.grant(id,member)
      else await repo.revoke(id,member)
    },
    async add(source:string,item:Pick<WorkItem,'id'|'kind'|'title'> & {labels?:string[];description?:string;backlog?:true;expectedTeam?:string}){
      if(item.backlog&&(!repo.advanced||item.kind!=='ticket'))throw missing()
      await repo.lock();await access(source)
      let destination:string|undefined
      if(item.kind==='ticket' && await repo.space(source)){
        const settings=await eligibleRules(await repo.rules(source))
        destination=matchRoute(settings.routes,item.title,item.labels)?.destination
      }
      // A preview is a precondition, never authority to write to another team.
      if(item.expectedTeam!==destination)
        throw new RequestError(409,'ROUTE_CHANGED','Routing changed. Review the destination and submit again.')
      const id=destination??source
      if(destination)await access(destination)
      if(!(await repo.add(id,item)).rows.length){
        const [existing]=await repo.items(id,item.id)
        if(!existing||existing.kind!==item.kind||existing.title!==item.title) throw conflict()
        if(item.description!==undefined && item.description!==existing.description)throw conflict()
        if(item.labels && JSON.stringify(existing.labels)!==JSON.stringify(item.labels)) throw conflict()
        return
      }
      // INSERT grants cover only the core fields. Apply optional fields within this same transaction.
      if((item.labels?.length||item.description||item.backlog) && !(await repo.initializeIssue(id,item.id,item.labels??[],item.description??'',item.backlog)).length) throw missing()
      if(item.kind==='ticket') await applyRule(id,item.id,item.title)
    },
    async updateTickets(id:string,input:BulkIssues) {
      await repo.lock()
      await access(id)
      const {change}=input
      if('triage' in change && !repo.intakeEnabled) throw missing()
      if(!repo.advanced && 'status' in change && extraStatus.safeParse(change.status).success)
        throw new RequestError(409,'WORKFLOW_DISABLED','Advanced workflow is unavailable.')
      if('status' in change)await validateLane(id,change)
      await validateAssignee(id,change)
      const updated=await repo.updateTickets(id,input)
      // Throw inside the authenticated transaction to roll back all matching rows.
      if(updated.length!==input.items.length)
        throw new RequestError(409,'STALE_BATCH','A ticket changed or is unavailable. Review the selection and try again.')
      if('status' in change && change.status==='done')await checkCompletion(id,input.items.map(i=>i.id))
    },
    async reschedule(id:string,item:string,input:PlanningDateChange){
      await repo.lock()
      await access(id)
      const [current]=await repo.items(id,item)
      if(!current||current.kind==='ticket')throw missing()
      if(!(await repo.reschedule(id,item,input)).length)
        throw new RequestError(409,'STALE_ITEM','This item changed. Review the current dates before saving.')
    },
    async updateItem(id: string, item: string, change: WorkChange) {
      await repo.lock()
      await access(id)
      if(!repo.advanced && (extraStatus.safeParse(change.status).success || 'parentId' in change || 'blockers' in change))
        throw new RequestError(409,'WORKFLOW_DISABLED','Advanced workflow is unavailable.')
      if('parentId' in change || 'blockers' in change) {
        const items=await repo.items(id)
        const current=items.find(i=>i.id===item)
        if(!current) throw missing()
        if(!validRelations(items,{...current,...change}))
          throw new RequestError(400,'INVALID_LINK','Choose tickets in this project without circular dependencies.')
      }
      if('status' in change)await validateLane(id,change)
      await validateAssignee(id,change)
      if('linkedProject' in change){
        await access(id,true)
        const {linkedProject:target,...fields}=change
        if(!await repo.space(id)||!(await repo.items(id)).some(i=>i.id===item&&i.kind==='ticket'))throw missing()
        if(target){
          await access(target,true)
          if(await repo.space(target))throw missing()
        }
        await repo.assignProject(item,target??null)
        change=fields
      }
      const starting=cycleCommitmentsEnabled&&change.status==='in_progress'
        ? (await repo.items(id,item))[0]:undefined
      if (!(await repo.updateItem(id,item,change)).length) {
        if (!(await repo.items(id)).some(row => row.id === item)) throw missing()
        throw new RequestError(409,'STALE_ITEM','This item changed. Reopen it to review the latest version.')
      }
      if(starting?.kind==='sprint'&&starting.status==='todo')await repo.captureCycle(id,item)
      if(change.status==='done')await checkCompletion(id,[item])
    },
  }
}
