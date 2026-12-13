import type { DocumentInput, WorkflowSettings } from '../../shared/schemas/workspace-tools'
import type { WorkspaceSettings } from '../../shared/schemas/organizations'
import type {orgProjectRepository} from '../repositories/org-project-repository'
import type {organizationRepository} from '../repositories/organization-repository'
import type {OrgProject,Rollover,WorkItem,WorkChange,CommentInput} from '../../shared/schemas/project-work'
import type {TaskStatus} from '../../shared/schemas/tasks'
import {RequestError} from '../lib/api-error'

export function orgProjectService(repo:ReturnType<typeof orgProjectRepository>, directory:ReturnType<typeof organizationRepository>, actor:string, org:string) {
  const missing=()=>new RequestError(404,'NOT_FOUND','Project or work item unavailable.')
  const conflict=()=>new RequestError(409,'CONFLICT','The creation request conflicts with an existing record.')
  async function access(id?:string, ownerOnly=false) {
    const workspace=await directory.find(org)
    if (!workspace || (id && !await repo.find(id))) throw missing()
    if (ownerOnly && workspace.ownerId!==actor) throw new RequestError(403,'OWNER_REQUIRED','Only the workspace owner can manage projects.')
    return workspace.ownerId===actor
  }
  async function authorize(id: string, write: boolean) {
    await access(id, write)
  }
  async function applyRule(project:string,id:string,title:string) {
    const {rule}=await repo.rules()
    if(rule && title.toLowerCase().includes(rule.contains.toLowerCase())) {
      await repo.prioritize(project,id,rule.priority)
    }
  }
  const stale=()=>new RequestError(409,'STALE_VERSION','Someone saved a newer version. Copy your changes before reloading.')
  return {
    authorize,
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
    async rules(){await access();return repo.rules()},
    async setRules(input:WorkflowSettings){
      await repo.lock()
      await access(undefined,true)
      if((await repo.rules()).revision!==input.revision) throw stale()
      const next={...input,revision:input.revision+1}
      await repo.setRules(next)
      return next
    },
    async markRead(ids:string[]){
      await access()
      const visible=new Set((await repo.inbox(actor)).map(row=>row.id))
      if(ids.some(id=>!visible.has(id))) throw missing()
      await repo.markRead(actor,ids)
    },
    async comments(id:string,item:string) {
      await access(id)
      if (!await repo.item(id,item)) throw missing()
      return repo.comments(item)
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
      if (!(await repo.saveSettings(id, input)).length) throw new RequestError(404, 'NOT_FOUND', 'Settings unavailable.')
    },
    async planning(id: string) {
      await access(id)
      return { repository: await repo.repository(id), tickets: await repo.plans(id) }
    },
    async connect(id: string, repository: string | null) {
      await repo.lock()
      await access(id, true)
      await repo.connect(id, repository?.toLowerCase() ?? null)
    },
    async rollover(id:string,{source,target,tickets}:Rollover) {
      await repo.lock()
      await access(id)
      const items=await repo.items(id)
      const destination=items.find(i=>i.id===target && i.kind==='sprint')
      if(!destination || !items.some(i=>i.id===source && i.kind==='sprint')) throw missing()
      const eligible=new Set(items.filter(i=>i.kind==='ticket' && i.sprint===source && i.status!=='done').map(i=>i.id))
      if(destination.status==='done' || tickets.some(ticket=>!eligible.has(ticket))) throw stale()
      const moved=await repo.rollover(id,source,target,tickets)
      if(moved.length!==tickets.length) throw stale()
    },
    async assign(id: string, ticket: string, field: 'sprint' | 'epic', target: string | null) {
      await repo.lock()
      await access(id)
      const items = await repo.items(id)
      if (!items.some(i => i.id === ticket && i.kind === 'ticket')) throw missing()
      if (target && !items.some(i => i.id === target && i.kind === field)) throw missing()
      await repo.assign(id, ticket, field, target)
    },
    async importIssue(id: string, repository: string, number: number, title: string) {
      await repo.lock()
      await access(id)
      if (await repo.repository(id) !== repository) throw conflict()
      const source = repository + '/issues/' + number
      const existing = (await repo.plans(id)).find(row => row.source === source)
      if (existing) return existing.ticket
      const ticket = crypto.randomUUID()
      const summary = ('#' + number + ' ' + title).slice(0,160)
      await repo.add(id, { id: ticket, kind: 'ticket', title: summary })
      await applyRule(id,ticket,summary)
      await repo.linkIssue(id, ticket, source)
      return ticket
    },
    async inbox(){await access();return repo.inbox(actor)},
    async overview(){await access();return repo.overview()},
    async list(){await access();return repo.list()},
    async create(p:Pick<OrgProject,'id'|'name'>){
      await repo.lock();await access(undefined,true);await repo.create(p)
      const saved=await repo.find(p.id)
      if(!saved || saved.name!==p.name) throw conflict()
      return saved
    },
    async details(id:string){
      await access(id)
      return {rules:await repo.rules(),items:await repo.items(id),members:(await repo.members(id)).map(m=>m.id)}
    },
    async update(id:string,status:TaskStatus){await repo.lock();await access(id,true);await repo.update(id,status)},
    async membership(id:string,member:string,grant:boolean){
      await repo.lock();await access(id,true)
      if (!(await directory.people(org)).some(m=>m.id===member)) throw missing()
      if(grant) await repo.grant(id,member)
      else await repo.revoke(id,member)
    },
    async add(id:string,item:Pick<WorkItem,'id'|'kind'|'title'>){
      await repo.lock();await access(id)
      if(!(await repo.add(id,item)).rows.length){
        const existing=(await repo.items(id)).find(row=>row.id===item.id)
        if(!existing||existing.kind!==item.kind||existing.title!==item.title) throw conflict()
      } else if(item.kind==='ticket') await applyRule(id,item.id,item.title)
    },
    async updateItem(id: string, item: string, change: WorkChange) {
      await repo.lock()
      await access(id)
      if ('assignee' in change && change.assignee && change.assignee !== 'owner' &&
          !(await repo.members(id)).some(m => m.id === change.assignee)) {
        throw new RequestError(400,'INVALID_ASSIGNEE','Choose a current project editor.')
      }
      if (!(await repo.updateItem(id,item,change)).length) {
        if (!(await repo.items(id)).some(row => row.id === item)) throw missing()
        throw new RequestError(409,'STALE_ITEM','This item changed. Reopen it to review the latest version.')
      }
    },
  }
}
