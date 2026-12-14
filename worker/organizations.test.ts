import type { ClerkHonoVariables } from '@clerk/hono'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { createApp } from './app'
import type { TaskDatabase } from './db/client'
import { unauthenticated } from './lib/api-error'

const pg = new PGlite()
const db = drizzle(pg)
const app = createApp({
  connect: () => ({ db: db as unknown as TaskDatabase, close: async () => { } }),
  authenticate: async (c, next) => {
    const actor = c.req.header('test-user')
    if (!actor) throw unauthenticated()
    c.set('userId', actor)
    const identity = { users: { getUser: async () => ({ emailAddresses: [{ emailAddress: actor + '@example.org', verification: { status: actor === 'unverified' ? 'unverified' : 'verified' } }] }) } }
    c.set('clerk', identity as unknown as ClerkHonoVariables['clerk'])
    await next()
  },
})
function request(actor: string, path: string, method = 'GET', body?: unknown, enabled = true) {
  return app.request('/api/v1/organizations' + path, { method, headers: { 'test-user': actor, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { ISSUE_WORKFLOW_ENABLED:'true', ORGANIZATIONS_ENABLED: String(enabled) })
}
async function payload<T>(res: Response): Promise<T> {
  expect(res.ok).toBe(true)
  return (await res.json() as { data: T }).data
}
beforeAll(async () => {
  await pg.exec('create role taskflow_runtime;create role anon;create role authenticated;create role service_role;')
  await pg.exec(await readFile(new URL('../drizzle/0004_organization_foundation.sql', import.meta.url), 'utf8'))
  await pg.exec("create type public.task_status as enum ('todo','in_progress','done')")
  await pg.exec(await readFile(new URL('../drizzle/0005_organization_projects.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0006_project_planning.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0007_workspace_settings.sql', import.meta.url),'utf8'))
  await pg.exec("create type public.task_priority as enum ('low','medium','high')")
  await pg.exec(await readFile(new URL('../drizzle/0008_project_issues.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0009_issue_discussion.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0010_annual_billing.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0011_workspace_tools.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0012_issue_workflow.sql', import.meta.url),'utf8'))
  await pg.exec('set role taskflow_runtime')
}, 30000)
afterAll(() => pg.close())

it('creates a private workspace once, requires a session and respects the release flag', async () => {
  const id = crypto.randomUUID()
  expect((await request('', '')).status).toBe(401)
  expect((await request('alice', '', 'GET', undefined, false)).status).toBe(404)
  for (let i = 0; i < 2; i++)expect((await request('alice', '', 'POST', { id, name: 'Launch' })).status).toBe(201)
  expect(await payload(await request('bob', ''))).toEqual([])
  expect((await request('bob', '/' + id)).status).toBe(404)
  expect((await request('alice', '', 'POST', { id, name: 'Launch', ownerId: 'bob' })).status).toBe(400)
})

it('previews without granting access, checks verified email, and invalidates invites on rotation and removal', async () => {
  const id = crypto.randomUUID()
  await request('alice', '', 'POST', { id, name: 'Mobile' })
  const issue = async (email: string) => (await payload<{ code: string }>(await request('alice', '/' + id + '/invitations', 'POST', { email }))).code
  const redeem = (user: string, code: string, confirm = true) => request(user, '/redeem', 'POST', { code, confirm })
  const old = await issue('bob@example.org')
  const code = await issue('bob@EXAMPLE.ORG')
  expect((await redeem('bob', old)).status).toBe(404)
  expect((await redeem('carol', code)).status).toBe(404)
  expect((await redeem('bob', code, false)).status).toBe(200)
  expect((await request('bob', '/' + id)).status).toBe(404)
  expect((await redeem('bob', code)).status).toBe(200)
  expect((await redeem('bob', code)).status).toBe(200)
  expect((await request('bob', '/' + id + '/invitations', 'POST', { email: 'carol@example.org' })).status).toBe(403)
  const directory = await payload<{ people: { id: string }[]; invitations: unknown[] }>(await request('bob', '/' + id))
  expect(directory.invitations).toEqual([])
  expect(directory.people).toHaveLength(1)
  const pending = await issue('bob@example.org')
  expect((await request('alice', '/' + id + '/members/' + directory.people[0].id, 'DELETE')).status).toBe(204)
  expect((await redeem('bob', code)).status).toBe(404)
  expect((await redeem('bob', pending)).status).toBe(404)
  expect((await request('bob', '/' + id)).status).toBe(404)
  expect((await redeem('bob', await issue('bob@example.org'))).status).toBe(200)
})

it('denies expired, revoked and unverified invitations and direct runtime membership changes', async () => {
  const id = crypto.randomUUID()
  await request('owner', '', 'POST', { id, name: 'Private workspace' })
  const path = '/' + id + '/invitations'
  const issue = async () => (await payload<{ code: string }>(await request('owner', path, 'POST', { email: 'recipient@example.org' }))).code
  const redeem = (code: string) => request('recipient', '/redeem', 'POST', { code, confirm: true })
  const first = await issue()
  const directory = await payload<{ invitations: { digest: string }[] }>(await request('owner', '/' + id))
  expect((await request('owner', path + '/' + directory.invitations[0].digest, 'DELETE')).status).toBe(204)
  expect((await redeem(first)).status).toBe(404)
  const second = await issue()
  await pg.exec('RESET ROLE')
  try {
    await pg.query("update public.organization_invitations set expires_at=now()-interval '1 second' where org_id=$1", [id])
  } finally { await pg.exec('SET ROLE taskflow_runtime') }
  expect((await redeem(second)).status).toBe(404)
  const unverified = await payload<{ code: string }>(await request('owner', path, 'POST', { email: 'unverified@example.org' }))
  expect((await request('unverified', '/redeem', 'POST', { code: unverified.code, confirm: true })).status).toBe(404)
  await expect(pg.query('insert into public.organization_members(org_id,user_id,joined_via) values ($1,$2,$3)', [id, 'recipient', 'recipient@example.org'])).rejects.toMatchObject({ code: '42501' })
})

it('provisions one default project, scopes project switching and persists colored work statuses', async () => {
  const org=crypto.randomUUID()
  const path='/'+org+'/projects'
  for(let i=0;i<2;i++)await request('manager','','POST',{id:org,name:'Team'})
  expect(await payload(await request('manager',path))).toEqual([{id:org,name:'General',status:'todo'}])
  const project=crypto.randomUUID()
  const selected=path+'/'+project
  expect((await request('manager',path,'POST',{id:project,name:'Roadmap'})).status).toBe(201)
  expect((await request('manager',selected,'PATCH',{status:'in_progress'})).status).toBe(204)
  const {code}=await payload<{code:string}>(await request('manager','/'+org+'/invitations','POST',{email:'editor@example.org'}))
  await request('editor','/redeem','POST',{code,confirm:true})
  expect(await payload(await request('editor',path))).toEqual([])
  const {people}=await payload<{people:{id:string}[]}>(await request('manager','/'+org))
  expect((await request('manager',selected+'/members','PUT',{member:people[0].id,grant:true})).status).toBe(204)
  for(const kind of ['ticket','sprint','epic']){
    const id=crypto.randomUUID()
    expect((await request('editor',selected+'/items','POST',{id,kind,title:'Release work',labels:['Feature']})).status).toBe(204)
    expect((await request('manager',path+'/'+org+'/items/'+id,'PATCH',{status:'done'})).status).toBe(404)
    expect((await request('editor',selected+'/items/'+id,'PATCH',{status:'done'})).status).toBe(204)
  }
  const settings = {name:'Sprint planning',description:'Roadmap for launch'}
  for (const base of ['/'+org,selected]) {
    expect((await request('editor',base+'/settings','PUT',settings)).status).toBe(403)
    expect((await request('manager',base+'/settings','PUT',settings)).status).toBe(204)
    expect(await payload(await request('editor',base+'/settings'))).toEqual(settings)
    expect((await request('editor',base+'/logo','DELETE')).status).toBe(403)
  }
  const view=await payload<{items:{status:string}[]}>(await request('editor',selected))
  expect(view.items).toMatchObject(Array.from({length:3},()=>({labels:['Feature']})))
  expect(view.items.map(i=>i.status)).toEqual(['done','done','done'])
  expect((await request('editor',selected,'PATCH',{status:'done'})).status).toBe(403)
  await request('manager','/'+org+'/members/'+people[0].id,'DELETE')
  expect((await request('editor',selected)).status).toBe(404)
})

it('provisions one owned organization with General even for an invited member', async () => {
  const joined = crypto.randomUUID()
  await request('host', '', 'POST', { id: joined, name: 'Shared' })
  const invite = await payload<{code:string}>(await request('host', '/' + joined + '/invitations', 'POST', {email:'newcomer@example.org'}))
  await request('newcomer', '/redeem', 'POST', {code:invite.code, confirm:true})
  for (let attempt = 0; attempt < 2; attempt++) {
    const rows = await payload<{id:string;ownerId:string}[]>(await request('newcomer', '/bootstrap', 'POST'))
    expect(rows).toHaveLength(2)
    const owned = rows.filter(row => row.ownerId === 'newcomer')
    expect(owned).toHaveLength(1)
    expect(await payload(await request('newcomer', '/' + owned[0].id + '/projects'))).toEqual([
      {id:owned[0].id, name:'General', status:'todo'},
    ])
  }
})

it('enforces project and kind boundaries, preserves both assignments and deduplicates imports', async () => {
  const org = crypto.randomUUID()
  await request('planner', '', 'POST', { id: org, name: 'Studio' })
  const path = '/' + org + '/projects/' + org
  const call = (suffix: string, body: unknown, method = 'PUT') => request('planner', path + suffix, method, body)
  const ticket = crypto.randomUUID()
  const sprint = crypto.randomUUID()
  const epic = crypto.randomUUID()
  for (const [id, kind] of [[ticket,'ticket'],[sprint,'sprint'],[epic,'epic']]) {
    expect((await call('/items', {id,kind,title:'Test item'}, 'POST')).status).toBe(204)
  }
  expect((await call('/assignment',{ticket,field:'epic',target:sprint})).status).toBe(404)
  expect((await call('/assignment',{ticket,field:'epic',target:epic})).status).toBe(204)
  expect((await call('/assignment',{ticket,field:'sprint',target:sprint})).status).toBe(204)
  expect((await request('outsider',path+'/planning')).status).toBe(404)
  expect((await call('/repository',{repository:'../invalid'})).status).toBe(400)
  const repository='sample/project'
  expect((await call('/repository',{repository})).status).toBe(204)
  const issue={repository,number:42,title:'Fix navigation'}
  const imported=await payload(await call('/issues',issue,'POST'))
  expect(await payload(await call('/issues',issue,'POST'))).toEqual(imported)
  const plan=await payload<{tickets:unknown[]}>(await request('planner',path+'/planning'))
  const detail=await payload<{items:unknown[]}>(await request('planner',path))
  expect(detail.items).toContainEqual(expect.objectContaining({id:ticket,sprint,epic}))
  expect(plan.tickets).toHaveLength(2)
  expect(plan.tickets).toContainEqual(expect.objectContaining({ticket,sprint,epic}))
  const target=crypto.randomUUID()
  await call('/items',{id:target,kind:'sprint',title:'Next sprint'},'POST')
  const move={source:sprint,target,tickets:[ticket]}
  expect((await request('outsider',path+'/rollover','PUT',move)).status).toBe(404)
  expect((await call('/rollover',{...move,target:epic})).status).toBe(404)
  expect((await call('/rollover',{...move,tickets:[ticket,ticket]})).status).toBe(400)
  expect((await call('/rollover',{...move,tickets:[ticket,crypto.randomUUID()]})).status).toBe(409)
  expect((await call('/rollover',move)).status).toBe(204)
  expect((await call('/rollover',move)).status).toBe(409)
  const after=await payload<{tickets:unknown[]}>(await request('planner',path+'/planning'))
  expect(after.tickets).toContainEqual(expect.objectContaining({ticket,sprint:target,epic}))
})

it('isolates organization and project logos, limits uploads and protects reads', async ({onTestFinished}) => {
  const org = crypto.randomUUID()
  await request('designer','','POST',{id:org,name:'Creative'})
  const objects = new Map<string,ArrayBuffer>()
  const env = {
    ORGANIZATIONS_ENABLED:'true',
    SUPABASE_URL:'https://fixture.supabase.co',
    SUPABASE_STORAGE_SECRET_KEY:'sb_secret_fixture',
  }
  const endpoint=env.SUPABASE_URL+'/storage/v1/object/taskflow-workspace-logos'
  const storage=vi.spyOn(globalThis,'fetch').mockImplementation(async(url,init)=>{
    if(String(url)===endpoint.replace('/object/','/bucket/')) return Response.json({public:false})
    const key=String(url).slice(endpoint.length+1)
    if(init?.method==='POST'){
      objects.set(key,init.body as ArrayBuffer)
      return Response.json({})
    }
    if(init?.method==='DELETE'){
      objects.delete(JSON.parse(String(init.body)).prefixes[0])
      return Response.json([])
    }
    return objects.has(key)?new Response(objects.get(key),{headers:{'content-type':'image/png'}}):Response.json({code:'NoSuchKey'},{status:404})
  })
  onTestFinished(()=>{storage.mockRestore()})
  const logo = (project:boolean,method:string,body?:Uint8Array,actor='designer') =>
    app.request('/api/v1/organizations/'+org+(project?'/projects/'+org:'')+'/logo',{
      method,headers:{'Content-Type':'image/png','test-user':actor},body:body && new Uint8Array(body),
    },env)
  expect((await logo(false,'GET',undefined,'')).status).toBe(401)
  expect((await logo(false,'GET',undefined,'outsider')).status).toBe(404)
  expect((await logo(false,'PUT',new Uint8Array(99))).status).toBe(415)
  expect((await logo(false,'PUT',new Uint8Array(310000))).status).toBe(413)
  expect(storage).not.toHaveBeenCalled()
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAQAAAAEAAQAAAAB0CZXLAAAAH0lEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAvg0hAAAB8Wch7gAAAABJRU5ErkJggg==','base64')
  storage.mockResolvedValueOnce(Response.json({public:true}))
  expect((await logo(false,'PUT',bytes)).status).toBe(503)
  expect(objects.size).toBe(0)
  for (const project of [false,true]) {
    expect((await logo(project,'PUT',bytes)).status).toBe(204)
    const response=await logo(project,'GET')
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes)
  }
  expect(storage).toHaveBeenCalledWith(endpoint+'/organizations/'+org+'/logo.png',expect.objectContaining({
    method:'POST',redirect:'error',headers:expect.objectContaining({apikey:env.SUPABASE_STORAGE_SECRET_KEY,'x-upsert':'true'}),
  }))
  expect(objects.size).toBe(2)
  storage.mockResolvedValueOnce(Response.json({message:'private details'},{status:403}))
  const failed=await logo(false,'GET')
  expect(failed.status).toBe(503)
  expect(await failed.text()).not.toContain('private details')
  expect((await logo(true,'DELETE')).status).toBe(204)
  expect((await logo(true,'GET')).status).toBe(204)
  expect(objects.size).toBe(1)
})

it('saves issue fields, rejects stale changes and unassigns revoked editors', async () => {
  const id = crypto.randomUUID()
  await request('lead','','POST',{id,name:'Planning'})
  const path = '/'+id+'/projects/'+id
  const item = crypto.randomUUID()
  await request('lead',path+'/items','POST',{id:item,title:'Initial issue',kind:'ticket'})
  const {code} = await payload<{code:string}>(await request('lead','/'+id+'/invitations','POST',{email:'dev@example.org'}))
  await request('dev','/redeem','POST',{code,confirm:true})
  const {people} = await payload<{people:{id:string}[]}>(await request('lead','/'+id))
  const member = people[0].id
  const change = {title:'Release API',description:'Verify docs',status:'in_progress',priority:'high',
    startDate:'2026-01-01',dueDate:'2026-01-07',points:5,labels:['API'],revision:1,assignee:member}
  const patch = (actor:string,body:unknown)=>request(actor,path+'/items/'+item,'PATCH',body)
  expect((await patch('lead',change)).status).toBe(400)
  await request('lead',path+'/members','PUT',{member,grant:true})
  expect((await patch('dev',{...change,dueDate:'2025-01-01'})).status).toBe(400)
  expect((await patch('dev',change)).status).toBe(204)
  expect((await patch('lead',change)).status).toBe(409)
  const message={id:crypto.randomUUID(),parent:null,body:'New comment'}
  await request('lead',path+'/items/'+item+'/comments','POST',message)
  expect(await payload(await request('dev','/'+id+'/inbox'))).toMatchObject([{body:'New comment'}])
  const mark=()=>request('dev','/'+id+'/inbox/read','POST',{ids:[message.id]})
  expect((await mark()).status).toBe(204)
  expect((await mark()).status).toBe(204)
  expect(await payload(await request('dev','/'+id+'/inbox'))).toMatchObject([{read:true}])
  expect(await payload(await request('lead','/'+id+'/inbox'))).toEqual([])
  expect(await payload(await request('dev','/'+id+'/overview'))).toMatchObject([{projectId:id,assignee:member,labels:['API']}])
  expect((await request('dev','/'+id+'/billing')).status).toBe(403)
  const read = async ()=>(await payload<{items:unknown[]}>(await request('lead',path))).items[0]
  expect(await read()).toMatchObject({...change,revision:2})
  await request('lead',path+'/members','PUT',{member,grant:false})
  expect(await read()).toMatchObject({assignee:null,revision:3})
  expect(await payload(await request('dev','/'+id+'/overview'))).toEqual([])
  expect(await payload(await request('dev','/'+id+'/inbox'))).toEqual([])
  expect((await mark()).status).toBe(404)
  expect((await patch('dev',{status:'done'})).status).toBe(404)
})

it('protects project discussions, enforces authorship and scopes replies to one item', async()=>{
  const org = crypto.randomUUID()
  await request('writer','','POST',{id:org,name:'Threads'})
  const path = '/'+org+'/projects/'+org+'/items'
  const ids = [crypto.randomUUID(),crypto.randomUUID()]
  for (const id of ids) await request('writer',path,'POST',{id,title:'Issue',kind:'ticket'})
  const thread = path+'/'+ids[0]+'/comments'
  const root = {id:crypto.randomUUID(),body:'Ready?',parent:null}
  const reply = {id:crypto.randomUUID(),body:'Yes',parent:root.id}
  expect((await request('',thread)).status).toBe(401)
  expect((await request('writer',thread,'POST',{...root,author:'other'})).status).toBe(400)
  expect((await request('other',thread,'POST',root)).status).toBe(404)
  for (const message of [root,root,reply]) expect((await request('writer',thread,'POST',message)).status).toBe(204)
  expect((await request('writer',path+'/'+ids[1]+'/comments','POST',reply)).status).toBe(404)
  expect((await request('other',thread)).status).toBe(404)
  expect(await payload(await request('writer',thread))).toMatchObject([{...root,author:'writer'},reply])
})

it('checks plan pricing, reuses checkout, verifies paid access and stops renewals for the owner only',async()=>{
  const org=crypto.randomUUID()
  await request('payer','','POST',{id:org,name:'Subscription'})
  const base='/api/v1/organizations/'+org+'/billing'
  const env={ORGANIZATIONS_ENABLED:'true',RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',
    RAZORPAY_KEY_SECRET:'fixture',RAZORPAY_PLAN_ID:'plan_fixture'}
  function billing(action='',actor='payer',body:unknown={confirm:true}) {
    return app.request(base+action,{method:action?'POST':'GET',headers:{'test-user':actor,'Content-Type':'application/json'},
      body:action?JSON.stringify(body):undefined},env)
  }
  const sub={id:'sub_fixture',plan_id:env.RAZORPAY_PLAN_ID,quantity:1,total_count:5,status:'created',
    short_url:'https://rzp.io/i/test',paid_count:0,current_end:Math.floor(Date.now()/1000)+86400}
  const invoices=(actor='payer')=>app.request(base+'/invoices',{headers:{'test-user':actor}},env)
  const invoice={id:'inv_fixture',subscription_id:sub.id,currency:'INR',status:'paid',amount:1200,
    amount_paid:1200,created_at:1700000000,paid_at:1700000001,short_url:'https://rzp.io/i/test',customer_details:{name:'private'}}
  let amount=120
  let attempts=0
  let cancellation:unknown
  const mock=vi.spyOn(globalThis,'fetch').mockImplementation(async(url,options)=>{
    if(String(url).endsWith('/invoices?subscription_id=sub_fixture')) return Response.json({items:[invoice]})
    if(String(url).endsWith('/plans/plan_fixture')) return Response.json({id:sub.plan_id,period:'yearly',interval:1,item:{currency:'INR',amount}})
    if(String(url).endsWith('/subscriptions')) attempts++
    if(String(url).endsWith('/cancel')) cancellation=JSON.parse(String(options?.body))
    return Response.json(sub)
  })
  try {
    expect((await billing('/subscribe','other')).status).toBe(404)
    expect((await billing('/subscribe','payer',{confirm:true,amount:1})).status).toBe(400)
    expect(mock).not.toHaveBeenCalled()
    expect((await billing('/subscribe')).status).toBe(502)
    expect(attempts).toBe(0)
    amount=1200
    for(let i=0;i<2;i++) expect(await payload(await billing('/subscribe'))).toMatchObject({checkout:sub.short_url})
    expect(attempts).toBe(1)
    expect((await invoices('other')).status).toBe(404)
    expect(await payload(await invoices())).toEqual([{id:invoice.id,issued:invoice.created_at,paid:invoice.paid_at,
      amount:1200,amountPaid:1200,status:'paid',receipt:invoice.short_url}])
    invoice.short_url='https://rzp.io.example.com/unsafe'
    expect(await payload(await invoices())).toEqual([expect.not.objectContaining({receipt:expect.anything()})])
    invoice.subscription_id='sub_other'
    expect((await invoices()).status).toBe(502)
    sub.short_url='https://example.org'
    expect(await payload(await billing())).not.toHaveProperty('checkout')
    sub.status='active'
    expect(await payload(await billing())).not.toHaveProperty('report')
    sub.paid_count=1
    expect(await payload(await billing())).toMatchObject({report:[{name:'General',tickets:0}]})
    expect(await payload(await billing('/cancel'))).toMatchObject({stopping:true})
    expect(cancellation).toEqual({cancel_at_cycle_end:true})
    sub.current_end=1
    expect(await payload(await billing())).not.toHaveProperty('report')
  } finally {mock.mockRestore()}
})

it('fails closed when billing is disabled or checkout creation times out',async()=>{
  const org=crypto.randomUUID()
  await request('sandbox','','POST',{id:org,name:'Sandbox'})
  const path='/'+org+'/billing'
  expect(await payload(await request('sandbox',path))).toEqual({mode:'disabled',status:'disabled'})
  const env={ORGANIZATIONS_ENABLED:'true',RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',
    RAZORPAY_KEY_SECRET:'fixture',RAZORPAY_PLAN_ID:'plan_fixture'}
  const attempt=()=>app.request('/api/v1/organizations'+path+'/subscribe',{method:'POST',
    headers:{'test-user':'sandbox','Content-Type':'application/json'},body:JSON.stringify({confirm:true})},env)
  const mock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({
    id:env.RAZORPAY_PLAN_ID,period:'yearly',interval:1,item:{currency:'INR',amount:1200},
  })).mockRejectedValueOnce(new Error('timeout'))
  try {
    expect((await attempt()).status).toBe(502)
    expect((await attempt()).status).toBe(409)
    expect(mock).toHaveBeenCalledTimes(2)
  } finally {mock.mockRestore()}
})

it('shares workspace documents with members and refuses stale and cross-tenant writes',async()=>{
  const org=crypto.randomUUID()
  await request('writer','','POST',{id:org,name:'Books'})
  const path='/'+org+'/documents'
  const input={id:crypto.randomUUID(),title:'Specification',body:'Initial',revision:0}
  expect((await request('',path)).status).toBe(401)
  expect((await request('writer',path,'PUT',{...input,org})).status).toBe(400)
  expect(await payload(await request('writer',path,'PUT',input))).toMatchObject({revision:1})
  const {code}=await payload<{code:string}>(await request('writer','/'+org+'/invitations','POST',{email:'reader@example.org'}))
  await request('reader','/redeem','POST',{code,confirm:true})
  const edit={...input,revision:1,body:'Reviewed'}
  expect(await payload(await request('reader',path,'PUT',edit))).toMatchObject({revision:2})
  expect((await request('writer',path,'PUT',edit)).status).toBe(409)
  expect((await request('outsider',path+'/'+input.id)).status).toBe(404)
  const other=crypto.randomUUID()
  await request('outsider','','POST',{id:other,name:'Outside'})
  expect((await request('outsider','/'+other+'/documents','PUT',{...edit,revision:2})).status).toBe(409)
  expect(await payload(await request('writer',path+'/'+input.id))).toMatchObject({body:'Reviewed'})
  expect((await request('reader','/'+org+'/rules','PUT',await payload(await request('reader','/'+org+'/rules')))).status).toBe(403)
})

it('only applies priority automation on new matching tickets and guards rule revisions',async()=>{
  const id=crypto.randomUUID()
  await request('planner','','POST',{id,name:'Flow'})
  const path='/'+id+'/rules'
  const input={revision:0,names:{todo:'Ready',in_progress:'Working',done:'Shipped'},
    labels:[{name:'Regression',group:'Quality'}],rule:{contains:'bug',priority:'high'}}
  expect((await request('planner',path,'PUT',{...input,labels:[...input.labels,...input.labels]})).status).toBe(400)
  expect(await payload(await request('planner',path,'PUT',input))).toMatchObject({revision:1})
  expect((await request('planner',path,'PUT',input)).status).toBe(409)
  const base='/'+id+'/projects/'+id
  for(const title of ['BUG in search','Improve navigation']) {
    expect((await request('planner',base+'/items','POST',{title,kind:'ticket',id:crypto.randomUUID()})).ok).toBe(true)
  }
  expect(await payload(await request('planner',base))).toMatchObject({items:[{priority:'high'},{priority:'medium'}]})
})

it('checks workflow links, stages, retries and private subscriptions within project access',async()=>{
  const org=crypto.randomUUID()
  const path='/'+org+'/projects/'+org
  await request('planner','','POST',{id:org,name:'Workflow team'})
  const ids=[crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()]
  for(const id of ids) expect((await request('planner',path+'/items','POST',{id,kind:'ticket',title:'Issue '+id})).status).toBe(204)
  const item=(i:number)=>path+'/items/'+ids[i]
  const update=(i:number,parentId:string|null,blockers:string[])=>request('planner',item(i),'PATCH',{
    revision:1,status:'in_review',priority:'medium',description:'',title:'Linked ticket',labels:[],assignee:null,
    startDate:null,dueDate:null,points:null,parentId,blockers,
  })
  const other=crypto.randomUUID()
  const foreign=crypto.randomUUID()
  expect((await request('planner','/'+org+'/projects','POST',{id:other,name:'Second'})).status).toBe(201)
  expect((await request('planner','/'+org+'/projects/'+other+'/items','POST',{id:foreign,kind:'ticket',title:'Foreign ticket'})).status).toBe(204)
  expect((await update(1,foreign,[])).status).toBe(400)
  expect((await update(1,null,[foreign])).status).toBe(400)
  expect((await update(1,ids[0],[ids[2]])).status).toBe(204)
  expect((await update(0,ids[1],[])).status).toBe(400)
  expect((await update(2,null,[ids[0]])).status).toBe(400)
  expect((await update(2,null,[crypto.randomUUID()])).status).toBe(400)
  expect((await request('planner',item(0),'PATCH',{status:'cancelled',revision:1})).status).toBe(204)
  expect((await request('planner',item(2),'PATCH',{status:'backlog',revision:1})).status).toBe(204)
  const subscribe=item(1)+'/subscription'
  expect((await request('',subscribe,'PUT',{following:true})).status).toBe(401)
  expect((await request('other',subscribe,'PUT',{following:true})).status).toBe(404)
  for(let i=0;i<2;i++)expect((await request('planner',subscribe,'PUT',{following:true})).status).toBe(204)
  const view=await payload<{items:{status:string}[];following:string[]}>(await request('planner',path))
  expect(view.items).toEqual(expect.arrayContaining([
    expect.objectContaining({parentId:ids[0],blockers:[ids[2]],status:'in_review'}),
    expect.objectContaining({status:'backlog'}),expect.objectContaining({status:'cancelled'}),
  ]))
  expect(view.following).toEqual([ids[1]])
  await request('planner',subscribe,'PUT',{following:false})
  expect(await payload(await request('planner',path))).toMatchObject({following:[]})
  expect((await request('other',path+'/reviews')).status).toBe(404)
  expect((await request('other',item(0)+'/images/'+crypto.randomUUID())).status).toBe(404)
})

it('keeps basic issue editing available with workflow disabled and rejects advanced changes',async()=>{
  const org=crypto.randomUUID()
  const item=crypto.randomUUID()
  const path='/api/v1/organizations/'+org+'/projects/'+org
  await request('planner','','POST',{id:org,name:'Basic workflow'})
  function basic(route:string,method='GET',body?:unknown){
    return app.request(path+route,{method,headers:{'test-user':'planner','Content-Type':'application/json'},
      body:JSON.stringify(body)},{ORGANIZATIONS_ENABLED:'true'})
  }
  expect((await basic('/items','POST',{id:item,kind:'ticket',title:'Basic issue'})).status).toBe(204)
  expect((await basic('/items/'+item,'PATCH',{status:'in_review',revision:1})).status).toBe(409)
  expect((await basic('/items/'+item,'PATCH',{status:'done',revision:1})).status).toBe(204)
  expect(await payload(await basic(''))).toMatchObject({advanced:false,following:[],items:[{status:'done'}]})
})
