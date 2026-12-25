import { issueGrant } from '../services/mcp-access'
import { projectRpc, supportsProtocol } from '../services/project-mcp'
import { scheduleInput } from '../../shared/schemas/schedules'
import { schedulesEnabled,validStart } from '../services/schedules'
import { projectGithub } from './github'
import {initiativeDirectoryQuery,recordInput} from '../../shared/schemas/project-record'
import {viewInput,viewUpdate,workspaceViewsQuery} from '../../shared/schemas/project-view'
import { notificationRoutes } from './notifications'
import { z } from 'zod'
import { imageLimit,imageStorage } from '../services/issue-assets'
import { readReviews } from '../services/github-reviews'
import { subscription } from '../../shared/schemas/issue-workflow'
import { contentSearch } from '../../shared/schemas/workspace-tools'
import { documentInput, markRead, workflowSettings } from '../../shared/schemas/workspace-tools'
import { billingConsent } from '../../shared/schemas/billing'
import { manageBilling } from '../services/billing'
import { billingRepository } from '../repositories/billing-repository'
import { workspaceLogo, validateLogo } from '../services/workspace-logo'
import { teamAction, workspaceSettings, logoBytes } from '../../shared/schemas/organizations'
import { commentReaction, planningDateChange, issuePageQuery, duplicateIssue, bulkIssues, commentInput, workChange, rollover, assignment, connectRepo, importIssue, newProject,createWork,statusChange,projectAccess } from '../../shared/schemas/project-work'
import { orgProjectService } from '../services/org-project-service'
import { orgProjectRepository } from '../repositories/org-project-repository'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createOrganization, inviteDigest, inviteMember, orgIdSchema, redeemInvitation } from '../../shared/schemas/organizations'
import { withClerkTransaction, type TaskTransaction } from '../db/authenticated-transaction'
import type { openDatabase } from '../db/client'
import type { ApiEnv } from '../middleware/clerk-session'
import { RequestError, unauthenticated } from '../lib/api-error'
import { parse, readJson } from '../lib/request'
import { organizationRepository } from '../repositories/organization-repository'
import { organizationService } from '../services/organization-service'
import { projectGithubBinding } from '../repositories/github-delivery-repository'

export function organizationRoutes(connect: typeof openDatabase) {
  const app = new Hono<ApiEnv>()
  app.use('*', async (c, next) => {
    if (!c.get('userId')) throw unauthenticated()
    if(c.env.LOCAL_TEAM_PREVIEW==='true' && c.env.APP_ENV==='development' && !c.env.HYPERDRIVE &&
      ['localhost','127.0.0.1','[::1]'].includes(new URL(c.req.url).hostname)){
      c.env={...c.env,WORKSPACE_TEAMS_ENABLED:'true',TEAM_SPACES_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',ISSUE_INTAKE_ENABLED:'true'}
    }
    if (c.env.ORGANIZATIONS_ENABLED !== 'true') throw new RequestError(404, 'NOT_FOUND', 'Workspace unavailable.')
    await next()
  })
  const limit = (maxSize: number) => bodyLimit({ maxSize, onError: () => { throw new RequestError(413, 'BODY_TOO_LARGE', 'Request too large.') } })
  app.use('*', (c, next) => limit(c.req.path.endsWith('/images') ? imageLimit : c.req.path.endsWith('/logo') ? logoBytes : c.req.path.endsWith('/documents') ? 53248 : c.req.path.endsWith('/rules') ? 131072 : c.req.path.endsWith('/teams') ? 12288 : c.req.path.endsWith('/items') || c.req.path.endsWith('/records') || c.req.path.includes('/items/') ? 16384 : 4096)(c, next))
  const id = (c: Context<ApiEnv>) => parse(orgIdSchema, c.req.param('org'))
  async function run<T>(c: Context<ApiEnv>, action: (service: ReturnType<typeof organizationService>) => Promise<T>) {
    const actor = c.get('userId')
    const { db, close } = connect(c.env)
    try { return await withClerkTransaction(db, actor, tx => action(organizationService(organizationRepository(tx, actor), actor))) }
    finally { await close() }
  }
  app.get('/:org/audit',async c=>{
    if(c.env.WORKSPACE_EVENTS_ENABLED!=='true')return c.json({data:null})
    const before=parse(z.string().regex(/^[1-9]\d{0,18}$/).refine(v=>BigInt(v)<=9223372036854775807n),
      c.req.query('before')??'9223372036854775807')
    return c.json({data:await run(c,s=>s.audit(id(c),before))})
  })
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
  async function projects<T>(c: Context<ApiEnv>, action: (service: Projects, tx:TaskTransaction) => Promise<T>) {
    const org = id(c)
    const actor = c.get('userId')
    const {db,close} = connect(c.env)
    try { return await withClerkTransaction(db, actor, tx => action(orgProjectService(orgProjectRepository(tx,org,c.env.ISSUE_WORKFLOW_ENABLED==='true',c.env.WORKSPACE_TEAMS_ENABLED==='true',c.env.TEAM_SPACES_ENABLED==='true'&&c.env.WORKSPACE_TEAMS_ENABLED==='true'&&c.env.ISSUE_WORKFLOW_ENABLED==='true',c.env.ISSUE_INTAKE_ENABLED==='true' && c.env.ISSUE_WORKFLOW_ENABLED==='true'), organizationRepository(tx,actor),actor,org,c.env.CYCLE_HISTORY_ENABLED==='true',c.env.CYCLE_COMMITMENTS_ENABLED==='true',c.env.CYCLE_SCOPE_TIMELINE_ENABLED==='true'),tx)) }
    finally { await close() }
  }
  const pid = (c:Context<ApiEnv>)=>parse(orgIdSchema,c.req.param('project'))
  const base = '/:org/projects'
  const path = '/:org/projects/:project'
  app.post(path+'/mcp/grant',async c=>{
    parse(z.strictObject({allowProjectRead:z.literal(true)}),await readJson(c))
    const session=c.get('clerkSessionId')
    if(!session)throw unauthenticated()
    await projects(c,s=>s.authorize(pid(c),false))
    const url=new URL(c.req.url).origin+c.req.path.slice(0,-6)
    return c.json({data:issueGrant(c.env,url,c.get('userId'),session)})
  })
  app.all(path + '/mcp', async c => {
    c.header('Cache-Control','private, no-store')
    const origin = c.req.header('Origin')
    if (origin !== undefined && origin !== new URL(c.req.url).origin) return c.body(null,403)
    if (c.req.method !== 'POST') return c.body(null,405,{Allow:'POST'})
    if (!supportsProtocol(c.req.header('MCP-Protocol-Version'))) return c.body(null,400)
    const input = await readJson(c)
    const project = pid(c)
    const response = await projects(c,async service=>{
      await service.authorize(project,false)
      return projectRpc(input,()=>service.projectItems(project))
    })
    return response ? c.json(response) : c.body(null,202)
  })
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
  app.post('/:org/search',async c=>{
    const input=parse(contentSearch,await readJson(c))
    c.header('Cache-Control','private, no-store')
    return c.json({data:await projects(c,s=>s.search(input))})
  })
  app.get('/:org/documents',async c=>c.json({data:await projects(c,s=>s.documents())}))
  app.get('/:org/documents/:doc/history',async c=>{
    const doc=parse(orgIdSchema,c.req.param('doc'))
    return c.json({data:await projects(c,s=>s.history(doc))})
  })
  app.get('/:org/documents/:doc',async c=>{
    const doc=parse(orgIdSchema,c.req.param('doc'))
    return c.json({data:await projects(c,s=>s.document(doc))})
  })
  app.put('/:org/documents',async c=>{
    const input=parse(documentInput,await readJson(c))
    return c.json({data:await projects(c,s=>s.saveDocument(input))})
  })
  app.get('/:org/spaces',async c=>c.json({data:await projects(c,s=>s.spaces())}))
  app.get('/:org/spaces/:project/preview',async c=>c.json({data:await projects(c,s=>s.preview(pid(c)))}))
  app.get('/:org/spaces/:project/rules',async c=>c.json({data:await projects(c,s=>s.rules(pid(c)))}))
  app.put('/:org/spaces/:project/rules',async c=>{
    const input=parse(workflowSettings,await readJson(c))
    return c.json({data:await projects(c,s=>s.setRules(input,pid(c)))})
  })
  app.get('/:org/teams',async c=>c.json({data:await projects(c,s=>s.teams())}))
  app.post('/:org/teams',async c=>{
    const action=parse(teamAction,await readJson(c))
    await projects(c,s=>s.manageTeam(action))
    return c.body(null,204)
  })
  app.get('/:org/rules',async c=>c.json({data:await projects(c,s=>s.rules())}))
  app.put('/:org/rules',async c=>{
    const input=parse(workflowSettings,await readJson(c))
    return c.json({data:await projects(c,s=>s.setRules(input))})
  })
  app.route('/:org/notifications', notificationRoutes(connect))
  app.post('/:org/inbox/read',async c=>{
    const {ids}=parse(markRead,await readJson(c))
    await projects(c,s=>s.markRead(ids))
    return c.body(null,204)
  })
  app.get('/:org/inbox',async c=>c.json({data:await projects(c,s=>s.inbox())}))
  app.get('/:org/initiatives',async c=>{
    const input=parse(initiativeDirectoryQuery,c.req.query())
    c.header('Cache-Control','private, no-store')
    return c.json({data:await projects(c,s=>s.workspaceInitiatives(input))})
  })
  app.get('/:org/overview',async c=>c.json({data:await projects(c,s=>s.overview())}))
  app.get(base,async c=>c.json({data:await projects(c,s=>s.list())}))
  app.post(base,async c=>{
    const input=parse(newProject,await readJson(c))
    return c.json({data:await projects(c,s=>s.create(input))},201)
  })
  app.route(path+'/github',projectGithub(
    (c,owner=false)=>projects(c,s=>s.authorize(pid(c),owner)),
    (c,issue)=>projects(c,s=>s.importAuthorizedIssue(pid(c),issue)),
    {
      lookup:(c,source)=>projects(c,s=>s.linkedIssue(pid(c),source)),
      pull:(c,link,status)=>projects(c,s=>s.updateTickets(pid(c),{
        items:[{id:link.ticket,revision:link.revision}],change:{status},
      })),
      binding:c=>projects(c,async(s,tx)=>{
        await s.authorize(pid(c),true)
        return projectGithubBinding(tx,pid(c),c.get('userId')).read()
      }),
      activity:c=>projects(c,async(s,tx)=>{
        await s.authorize(pid(c),true)
        return projectGithubBinding(tx,pid(c),c.get('userId')).activity()
      }),
      bind:(c,binding)=>projects(c,async(s,tx)=>{
        await s.authorize(pid(c),true)
        try {await projectGithubBinding(tx,pid(c),c.get('userId')).replace(binding)}
        catch(error){
          const cause=error instanceof Error&&error.cause?error.cause:error
          if(cause&&typeof cause==='object'&&'code' in cause&&cause.code==='23505')
            throw new RequestError(409,'GITHUB_BINDING_CONFLICT','This repository is unavailable for automatic sync.')
          throw error
        }
      }),
      unbind:c=>projects(c,async(s,tx)=>{
        await s.authorize(pid(c),true)
        await projectGithubBinding(tx,pid(c),c.get('userId')).remove()
      }),
    },
  ))
  const schedules=path+'/schedules'
  function requireSchedules(c:Context<ApiEnv>){
    if(!schedulesEnabled(c.env))throw new RequestError(404,'NOT_FOUND','Schedules unavailable.')
  }
  app.get(schedules,async c=>{
    requireSchedules(c)
    return c.json({data:await projects(c,s=>s.schedules(pid(c)))})
  })
  app.post(schedules,async c=>{
    requireSchedules(c)
    const input=parse(scheduleInput.refine(row=>validStart(row,new Date().toISOString().slice(0,10)),
      'Start within the next year, including today (UTC).'),await readJson(c))
    await projects(c,s=>s.schedule(pid(c),input))
    return c.body(null,204)
  })
  app.delete(schedules+'/:schedule',async c=>{
    requireSchedules(c)
    const key=parse(z.uuid(),c.req.param('schedule'))
    await projects(c,s=>s.stopSchedule(pid(c),key))
    return c.body(null,204)
  })
  app.get(path,async c=>c.json({data:{...await projects(c,s=>s.details(pid(c))),editViews:c.env.SHARED_VIEW_EDITING_ENABLED==='true',schedules:schedulesEnabled(c.env),githubSlug:c.env.GITHUB_APP_SLUG?.match(/^[a-z0-9-]+$/)?.[0],images:c.env.ISSUE_IMAGES_ENABLED==='true',reviews:c.env.GITHUB_REVIEW_PROJECT===pid(c)&&!!c.env.GITHUB_REVIEW_TOKEN}}))
  app.get(path + '/planning', async c => c.json({ data: await projects(c, s => s.planning(pid(c))) }))
  app.get(path+'/activity',async c=>c.json({data:await projects(c,s=>s.activity(pid(c)))}))
  app.get(path+'/records',async c=>c.json({data:await projects(c,s=>s.records(pid(c)))}))
  app.put(path+'/records',async c=>{
    const input=parse(recordInput,await readJson(c))
    await projects(c,s=>s.saveRecord(pid(c),input))
    return c.body(null,204)
  })
  app.get('/:org/views',async c=>{
    const filters=parse(workspaceViewsQuery,c.req.query())
    return c.json({data:await projects(c,s=>s.workspaceViews(filters))})
  })
  app.get(path+'/views/:view',async c=>{
    const view=parse(orgIdSchema,c.req.param('view'))
    return c.json({data:await projects(c,s=>s.sharedView(pid(c),view,c.env.SHARED_VIEW_EDITING_ENABLED==='true'))})
  })
  app.post(path+'/views',async c=>{
    const input=parse(viewInput,await readJson(c))
    await projects(c,s=>s.publish(pid(c),input))
    return c.body(null,204)
  })
  app.patch(path+'/views/:view',async c=>{
    if(c.env.SHARED_VIEW_EDITING_ENABLED!=='true')throw new RequestError(404,'NOT_FOUND','Shared view editing unavailable.')
    const view=parse(orgIdSchema,c.req.param('view'))
    const input=parse(viewUpdate,await readJson(c))
    return c.json({data:await projects(c,s=>s.updateView(pid(c),view,input))})
  })
  app.delete(path+'/views/:view',async c=>{
    const view=parse(orgIdSchema,c.req.param('view'))
    await projects(c,s=>s.removeView(pid(c),view))
    return c.body(null,204)
  })
  app.put(path + '/repository', async c => {
    const { repository } = parse(connectRepo, await readJson(c))
    await projects(c, s => s.connect(pid(c), repository))
    return c.body(null, 204)
  })
  app.put(path+'/items/:item/duplicate',async c=>{
    const input=parse(duplicateIssue,await readJson(c))
    await projects(c,s=>s.duplicate(pid(c),parse(orgIdSchema,c.req.param('item')),input.target,input.revision))
    return c.body(null,204)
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
  app.get(path+'/issues',async c=>{
    const filters=parse(issuePageQuery,c.req.query())
    return c.json({data:await projects(c,s=>s.issuePage(pid(c),filters))})
  })
  app.patch(path+'/items',async c=>{
    const input=parse(bulkIssues,await readJson(c))
    await projects(c,s=>s.updateTickets(pid(c),input))
    return c.body(null,204)
  })
  app.post(path+'/items',async c=>{
    const input=parse(createWork,await readJson(c))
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
    const page=parse(z.coerce.number().int().min(1).max(1000).default(1),c.req.query('page'))
    const number=parse(z.coerce.number().int().positive().optional(),c.req.query('pull'))
    await projects(c,s=>s.authorize(project,false))
    const data=await readReviews(c.env,project,number,page)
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
    return c.json({data:await projects(c,s=>s.comments(pid(c),item,c.env.ISSUE_REACTIONS_ENABLED==='true'))})
  })
  app.put(thread+'/:comment/reaction',async c=>{
    if(c.env.ISSUE_REACTIONS_ENABLED!=='true')throw new RequestError(404,'NOT_FOUND','Reactions unavailable.')
    const item=parse(orgIdSchema,c.req.param('item'))
    const comment=parse(orgIdSchema,c.req.param('comment'))
    const input=parse(commentReaction,await readJson(c))
    await projects(c,s=>s.react(pid(c),item,comment,input))
    return c.body(null,204)
  })
  app.post(thread,async c=>{
    const item = parse(orgIdSchema,c.req.param('item'))
    const input = parse(commentInput,await readJson(c))
    await projects(c,s=>s.post(pid(c),item,input))
    return c.body(null,204)
  })
  app.patch(path+'/items/:item/dates',async c=>{
    const change=parse(planningDateChange,await readJson(c))
    await projects(c,s=>s.reschedule(pid(c),parse(orgIdSchema,c.req.param('item')),change))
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
