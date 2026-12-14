import { z } from 'zod'
import { imageLimit,imageStorage } from '../services/issue-assets'
import { readReviews } from '../services/github-reviews'
import { subscription } from '../../shared/schemas/issue-workflow'
import { documentInput, markRead, workflowSettings } from '../../shared/schemas/workspace-tools'
import { billingConsent } from '../../shared/schemas/billing'
import { manageBilling } from '../services/billing'
import { billingRepository } from '../repositories/billing-repository'
import { workspaceLogo, validateLogo } from '../services/workspace-logo'
import { workspaceSettings, logoBytes } from '../../shared/schemas/organizations'
import { commentInput, workChange, rollover, assignment, connectRepo, importIssue, newProject,newWork,statusChange,projectAccess } from '../../shared/schemas/project-work'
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
  const limit = (maxSize: number) => bodyLimit({ maxSize, onError: () => { throw new RequestError(413, 'BODY_TOO_LARGE', 'Request too large.') } })
  app.use('*', (c, next) => limit(c.req.path.endsWith('/images') ? imageLimit : c.req.path.endsWith('/logo') ? logoBytes : c.req.path.endsWith('/documents') ? 53248 : c.req.path.endsWith('/rules') || c.req.path.includes('/items/') ? 16384 : 4096)(c, next))
  const id = (c: Context<ApiEnv>) => parse(orgIdSchema, c.req.param('org'))
  async function run<T>(c: Context<ApiEnv>, action: (service: ReturnType<typeof organizationService>) => Promise<T>) {
    const actor = c.get('userId')
    const { db, close } = connect(c.env)
    try { return await withClerkTransaction(db, actor, tx => action(organizationService(organizationRepository(tx, actor), actor))) }
    finally { await close() }
  }
  async function billing(c:Context<ApiEnv>,action:'read'|'subscribe'|'cancel'|'invoices') {
    const org=id(c)
    const actor=c.get('userId')
    c.header('Cache-Control','private, no-store')
    if(action==='subscribe' || action==='cancel') parse(billingConsent,await readJson(c))
    const data=await manageBilling(c.env,org,async work=>{
      const {db,close}=connect(c.env)
      try {
        return await withClerkTransaction(db,actor,async tx=>{
          await organizationService(organizationRepository(tx,actor),actor).authorize(org,true)
          return work(billingRepository(tx,org,c.env.RAZORPAY_MODE??'',c.env.ISSUE_WORKFLOW_ENABLED==='true'))
        })
      } finally {await close()}
    },action)
    return c.json({data})
  }
  app.get('/:org/billing/invoices',c=>billing(c,'invoices'))
  app.get('/:org/billing',c=>billing(c,'read'))
  app.post('/:org/billing/subscribe',c=>billing(c,'subscribe'))
  app.post('/:org/billing/cancel',c=>billing(c,'cancel'))
  type Projects = ReturnType<typeof orgProjectService>
  async function projects<T>(c: Context<ApiEnv>, action: (service: Projects) => Promise<T>) {
    const org = id(c)
    const actor = c.get('userId')
    const {db,close} = connect(c.env)
    try { return await withClerkTransaction(db, actor, tx => action(orgProjectService(orgProjectRepository(tx,org,c.env.ISSUE_WORKFLOW_ENABLED==='true'), organizationRepository(tx,actor),actor,org))) }
    finally { await close() }
  }
  const pid = (c:Context<ApiEnv>)=>parse(orgIdSchema,c.req.param('project'))
  const base = '/:org/projects'
  const path = '/:org/projects/:project'
  for (const prefix of ['/:org', path]) {
    function scope<T>(c: Context<ApiEnv>, fn: (service: Pick<Projects, 'authorize' | 'settings' | 'saveSettings'>, key: string) => Promise<T>) {
      return prefix === path ? projects(c, s => fn(s, pid(c))) : run(c, s => fn(s, id(c)))
    }
    app.get(prefix + '/settings', async c => c.json({ data: await scope(c, (s, key) => s.settings(key)) }))
    app.put(prefix + '/settings', async c => {
      const input = parse(workspaceSettings, await readJson(c))
      await scope(c, (s, key) => s.saveSettings(key, input))
      return c.body(null, 204)
    })
    app.on(['GET', 'PUT', 'DELETE'], prefix + '/logo', async c => {
      const method = c.req.method
      await scope(c, (s, key) => s.authorize(key, method !== 'GET'))
      const logo = workspaceLogo(c.env, id(c), prefix === path ? pid(c) : undefined)
      if (method === 'GET') {
        c.header('Cache-Control','private, no-store')
        const image = await logo.read()
        if (!image) return c.body(null, 204)
        c.header('Content-Type', 'image/png')
        c.header('Content-Security-Policy', "default-src 'none'; sandbox")
        return c.body(image)
      }
      if (method === 'DELETE') await logo.remove()
      else {
        const bytes = await c.req.arrayBuffer()
        validateLogo(bytes, c.req.header('Content-Type'))
        await logo.save(bytes)
      }
      return c.body(null, 204)
    })
  }
  app.get('/:org/documents',async c=>c.json({data:await projects(c,s=>s.documents())}))
  app.get('/:org/documents/:doc',async c=>{
    const doc=parse(orgIdSchema,c.req.param('doc'))
    return c.json({data:await projects(c,s=>s.document(doc))})
  })
  app.put('/:org/documents',async c=>{
    const input=parse(documentInput,await readJson(c))
    return c.json({data:await projects(c,s=>s.saveDocument(input))})
  })
  app.get('/:org/rules',async c=>c.json({data:await projects(c,s=>s.rules())}))
  app.put('/:org/rules',async c=>{
    const input=parse(workflowSettings,await readJson(c))
    return c.json({data:await projects(c,s=>s.setRules(input))})
  })
  app.post('/:org/inbox/read',async c=>{
    const {ids}=parse(markRead,await readJson(c))
    await projects(c,s=>s.markRead(ids))
    return c.body(null,204)
  })
  app.get('/:org/inbox',async c=>c.json({data:await projects(c,s=>s.inbox())}))
  app.get('/:org/overview',async c=>c.json({data:await projects(c,s=>s.overview())}))
  app.get(base,async c=>c.json({data:await projects(c,s=>s.list())}))
  app.post(base,async c=>{
    const input=parse(newProject,await readJson(c))
    return c.json({data:await projects(c,s=>s.create(input))},201)
  })
  app.get(path,async c=>c.json({data:{...await projects(c,s=>s.details(pid(c))),images:c.env.ISSUE_IMAGES_ENABLED==='true',reviews:c.env.GITHUB_REVIEW_PROJECT===pid(c)&&!!c.env.GITHUB_REVIEW_TOKEN}}))
  app.get(path + '/planning', async c => c.json({ data: await projects(c, s => s.planning(pid(c))) }))
  app.put(path + '/repository', async c => {
    const { repository } = parse(connectRepo, await readJson(c))
    await projects(c, s => s.connect(pid(c), repository))
    return c.body(null, 204)
  })
  app.put(path + '/rollover', async c => {
    const input = parse(rollover, await readJson(c))
    await projects(c, s => s.rollover(pid(c), input))
    return c.body(null, 204)
  })
  app.put(path + '/assignment', async c => {
    const { ticket, field, target } = parse(assignment, await readJson(c))
    await projects(c, s => s.assign(pid(c), ticket, field, target))
    return c.body(null, 204)
  })
  app.post(path + '/issues', async c => {
    const input = parse(importIssue, await readJson(c))
    return c.json({ data: await projects(c, s => s.importIssue(pid(c), input.repository, input.number, input.title)) })
  })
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
  app.put(path+'/items/:item/subscription',async c=>{
    const item=parse(orgIdSchema,c.req.param('item'))
    const {following}=parse(subscription,await readJson(c))
    await projects(c,s=>s.subscribe(pid(c),item,following))
    return c.body(null,204)
  })
  app.get(path+'/reviews',async c=>{
    const project=pid(c)
    const number=parse(z.coerce.number().int().positive().optional(),c.req.query('pull'))
    await projects(c,s=>s.authorize(project,false))
    const data=await readReviews(c.env,project,number)
    await projects(c,s=>s.authorize(project,false))
    c.header('Cache-Control','private, no-store')
    return c.json({data})
  })
  const images=path+'/items/:item/images'
  app.post(images,async c=>{
    const item=parse(orgIdSchema,c.req.param('item'))
    await projects(c,s=>s.checkItem(pid(c),item))
    const image=crypto.randomUUID()
    await imageStorage(c.env,id(c),pid(c),item)(image,await c.req.arrayBuffer())
    return c.json({data:{image}},201)
  })
  app.get(images+'/:image',async c=>{
    const item=parse(orgIdSchema,c.req.param('item'))
    const image=parse(orgIdSchema,c.req.param('image'))
    await projects(c,s=>s.checkItem(pid(c),item))
    const bytes=await imageStorage(c.env,id(c),pid(c),item)(image)
    await projects(c,s=>s.checkItem(pid(c),item))
    return new Response(bytes,{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
  })
  const thread = path+'/items/:item/comments'
  app.get(thread,async c=>{
    const item = parse(orgIdSchema,c.req.param('item'))
    return c.json({data:await projects(c,s=>s.comments(pid(c),item))})
  })
  app.post(thread,async c=>{
    const item = parse(orgIdSchema,c.req.param('item'))
    const input = parse(commentInput,await readJson(c))
    await projects(c,s=>s.post(pid(c),item,input))
    return c.body(null,204)
  })
  app.patch(path+'/items/:item',async c=>{
    const change=parse(workChange,await readJson(c))
    await projects(c,s=>s.updateItem(pid(c),parse(orgIdSchema,c.req.param('item')),change));return c.body(null,204)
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
