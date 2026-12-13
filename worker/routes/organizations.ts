import { newProject,newWork,statusChange,projectAccess } from '../../shared/schemas/project-work'
import { orgProjectService } from '../services/org-project-service'
import { orgProjectRepository } from '../repositories/org-project-repository'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createOrganization, inviteDigest, inviteMember, orgIdSchema, redeemInvitation } from '../../shared/schemas/organizations'
import { withClerkTransaction } from '../db/authenticated-transaction'
import type { openDatabase } from '../db/client'
import type { ApiEnv } from '../middleware/clerk-session'
import { RequestError, unauthenticated } from '../lib/api-error'
import { parse, readJson } from '../lib/request'
import { organizationRepository } from '../repositories/organization-repository'
import { organizationService } from '../services/organization-service'

export function organizationRoutes(connect: typeof openDatabase) {
  const app = new Hono<ApiEnv>()
  app.use('*', async (c, next) => {
    if (!c.get('userId')) throw unauthenticated()
    if (c.env.ORGANIZATIONS_ENABLED !== 'true') throw new RequestError(404, 'NOT_FOUND', 'Workspace unavailable.')
    await next()
  })
  app.use('*', bodyLimit({ maxSize: 4096, onError: () => { throw new RequestError(413, 'BODY_TOO_LARGE', 'Request too large.') } }))
  const id = (c: Context<ApiEnv>) => parse(orgIdSchema, c.req.param('org'))
  async function run<T>(c: Context<ApiEnv>, action: (service: ReturnType<typeof organizationService>) => Promise<T>) {
    const actor = c.get('userId')
    const { db, close } = connect(c.env)
    try { return await withClerkTransaction(db, actor, tx => action(organizationService(organizationRepository(tx, actor), actor))) }
    finally { await close() }
  }
  type Projects = ReturnType<typeof orgProjectService>
  async function projects<T>(c: Context<ApiEnv>, action: (service: Projects) => Promise<T>) {
    const org = id(c)
    const actor = c.get('userId')
    const {db,close} = connect(c.env)
    try { return await withClerkTransaction(db, actor, tx => action(orgProjectService(orgProjectRepository(tx,org), organizationRepository(tx,actor),actor,org))) }
    finally { await close() }
  }
  const pid = (c:Context<ApiEnv>)=>parse(orgIdSchema,c.req.param('project'))
  const base = '/:org/projects'
  const path = '/:org/projects/:project'
  app.get(base,async c=>c.json({data:await projects(c,s=>s.list())}))
  app.post(base,async c=>{
    const input=parse(newProject,await readJson(c))
    return c.json({data:await projects(c,s=>s.create(input))},201)
  })
  app.get(path,async c=>c.json({data:await projects(c,s=>s.details(pid(c)))}))
  app.patch(path,async c=>{
    const {status}=parse(statusChange,await readJson(c))
    await projects(c,s=>s.update(pid(c),status));return c.body(null,204)
  })
  app.put(path+'/members',async c=>{
    const {member,grant}=parse(projectAccess,await readJson(c))
    await projects(c,s=>s.membership(pid(c),member,grant));return c.body(null,204)
  })
  app.post(path+'/items',async c=>{
    const input=parse(newWork,await readJson(c))
    await projects(c,s=>s.add(pid(c),input));return c.body(null,204)
  })
  app.patch(path+'/items/:item',async c=>{
    const {status}=parse(statusChange,await readJson(c))
    await projects(c,s=>s.updateItem(pid(c),parse(orgIdSchema,c.req.param('item')),status));return c.body(null,204)
  })
  app.post('/bootstrap', async c => c.json({ data: await run(c, s => s.bootstrap()) }))
  app.get('/', async c => c.json({ data: await run(c, s => s.list()) }))
  app.post('/', async c => {
    const input = parse(createOrganization, await readJson(c))
    return c.json({ data: await run(c, s => s.create(input)) }, 201)
  })
  app.get('/:org', async c => c.json({ data: await run(c, s => s.directory(id(c))) }))
  app.post('/:org/invitations', async c => {
    const { email } = parse(inviteMember, await readJson(c))
    return c.json({ data: await run(c, s => s.invite(id(c), email)) }, 201)
  })
  app.delete('/:org/invitations/:digest', async c => {
    await run(c, s => s.revoke(id(c), parse(inviteDigest, c.req.param('digest'))))
    return c.body(null, 204)
  })
  app.delete('/:org/members/:member', async c => {
    await run(c, s => s.remove(id(c), parse(orgIdSchema, c.req.param('member'))))
    return c.body(null, 204)
  })
  app.post('/redeem', async c => {
    const { code, confirm } = parse(redeemInvitation, await readJson(c))
    let emails: string[]
    try {
      const user = await c.get('clerk').users.getUser(c.get('userId'))
      emails = user.emailAddresses.filter(e => e.verification?.status === 'verified').map(e => e.emailAddress)
    } catch { throw new RequestError(503, 'IDENTITY_UNAVAILABLE', 'Email verification is temporarily unavailable.') }
    return c.json({ data: await run(c, s => s.redeem(code, emails, confirm)) })
  })
  return app
}
