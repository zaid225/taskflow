import type {orgProjectRepository} from '../repositories/org-project-repository'
import type {organizationRepository} from '../repositories/organization-repository'
import type {OrgProject,WorkItem} from '../../shared/schemas/project-work'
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
  return {
    async list(){await access();return repo.list()},
    async create(p:Pick<OrgProject,'id'|'name'>){
      await repo.lock();await access(undefined,true);await repo.create(p)
      const saved=await repo.find(p.id)
      if(!saved || saved.name!==p.name) throw conflict()
      return saved
    },
    async details(id:string){
      const owner=await access(id)
      return {items:await repo.items(id),members:owner?(await repo.members(id)).map(m=>m.id):[]}
    },
    async update(id:string,status:TaskStatus){await repo.lock();await access(id,true);await repo.update(id,status)},
    async membership(id:string,member:string,grant:boolean){
      await repo.lock();await access(id,true)
      if (!(await directory.people(org)).some(m=>m.id===member)) throw missing()
      if(grant) await repo.grant(id,member)
      else await repo.revoke(id,member)
    },
    async add(id:string,item:Omit<WorkItem,'status'>){
      await repo.lock();await access(id)
      if(!(await repo.add(id,item)).rows.length){
        const existing=(await repo.items(id)).find(row=>row.id===item.id)
        if(!existing||existing.kind!==item.kind||existing.title!==item.title) throw conflict()
      }
    },
    async updateItem(id:string,item:string,status:TaskStatus){
      await repo.lock();await access(id)
      if(!(await repo.updateItem(id,item,status)).length) throw missing()
    },
  }
}
