import { dispatchSchedules } from './services/schedules'
import { createHmac, generateKeyPairSync, randomBytes } from 'node:crypto'
import { annualCycles } from '../shared/schemas/billing'
import { dispatchGithubIssues } from './services/github-sync'
import { githubConfig,seal } from './services/github-app'
import { shiftDay,type Schedule } from '../shared/schemas/schedules'
import { dispatchAlerts } from './services/web-push'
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
  return app.request('/api/v1/organizations' + path, { method, headers: { 'test-user': actor, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { ISSUE_ALERTS_ENABLED:'true', ISSUE_WORKFLOW_ENABLED:'true', ORGANIZATIONS_ENABLED: String(enabled) })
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
  await pg.exec(`CREATE SCHEMA realtime; CREATE SCHEMA auth;
    CREATE TABLE realtime.messages (extension text);
    INSERT INTO realtime.messages VALUES ('broadcast');
    ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA realtime TO anon, authenticated;
    GRANT SELECT, INSERT ON realtime.messages TO anon, authenticated;
    CREATE POLICY other_application ON realtime.messages FOR ALL TO authenticated, anon USING (true) WITH CHECK (true);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT current_setting('test.jwt',true)::jsonb $$;
    CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.topic',true) $$;
    CREATE TABLE realtime.notifications (payload jsonb,event text,topic text,private boolean);
    CREATE FUNCTION realtime.send(jsonb,text,text,boolean) RETURNS void LANGUAGE sql AS $$ INSERT INTO realtime.notifications VALUES ($1,$2,$3,$4) $$;`)
  await pg.exec(await readFile(new URL('../scripts/sql/taskflow-workspace-realtime.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0013_issue_alerts.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../scripts/sql/taskflow-workspace-refresh.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0014_workspace_teams.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0015_project_views.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0016_project_records.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0017_issue_events.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0018_team_spaces.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0019_team_collaboration.sql',import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0020_issue_lanes.sql',import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0021_project_schedules.sql',import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0022_issue_intake.sql',import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0023_workspace_events.sql',import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../scripts/sql/taskflow-workspace-refresh.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../scripts/sql/taskflow-document-presence.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0024_issue_comment_reactions.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0025_shared_view_revision.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0026_cycle_closures.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0027_cycle_commitments.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0028_cycle_scope_timeline.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0029_github_issue_deliveries.sql', import.meta.url),'utf8'))
  await pg.exec(await readFile(new URL('../drizzle/0030_github_issue_sync.sql', import.meta.url),'utf8'))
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

it('reschedules roadmap items with revision checks and project editor permissions',async()=>{
  const org=crypto.randomUUID()
  const owner='roadmap-owner'
  const editor='roadmap-editor'
  await request(owner,'','POST',{id:org,name:'Launch planning'})
  const project='/'+org+'/projects/'+org
  const epic=crypto.randomUUID(), ticket=crypto.randomUUID()
  expect((await request(owner,project+'/items','POST',{id:epic,kind:'epic',title:'Release window'})).status).toBe(204)
  expect((await request(owner,project+'/items','POST',{id:ticket,kind:'ticket',title:'Release checklist'})).status).toBe(204)
  const {code}=await payload<{code:string}>(await request(owner,'/'+org+'/invitations','POST',{email:editor+'@example.org'}))
  await request(editor,'/redeem','POST',{code,confirm:true})
  const {people:[member]}=await payload<{people:{id:string}[]}>(await request(owner,'/'+org))
  const dates={startDate:'2027-01-04',dueDate:'2027-01-08',revision:1}
  const patch=(actor:string,value:unknown=dates,item=epic)=>request(actor,project+'/items/'+item+'/dates','PATCH',value)
  expect((await patch('')).status).toBe(401)
  expect((await patch('roadmap-outsider')).status).toBe(404)
  expect((await patch(editor)).status).toBe(404)
  expect((await patch(owner,{...dates,dueDate:'2027-01-03'})).status).toBe(400)
  expect((await patch(owner,{...dates,title:'Wrong contract'})).status).toBe(400)
  expect((await patch(owner,dates,ticket)).status).toBe(404)
  expect((await request(owner,project+'/members','PUT',{member:member.id,grant:true})).status).toBe(204)
  expect((await patch(editor)).status).toBe(204)
  expect((await patch(owner)).status).toBe(409)
  const overview=await payload<unknown[]>(await request(owner,'/'+org+'/overview'))
  expect(overview).toContainEqual(expect.objectContaining({
    id:epic,title:'Release window',status:'todo',startDate:dates.startDate,dueDate:dates.dueDate,revision:2,
  }))
  expect((await request(owner,project+'/members','PUT',{member:member.id,grant:false})).status).toBe(204)
  const clear={startDate:null,dueDate:null,revision:2}
  expect((await patch(editor,clear)).status).toBe(404)
  expect((await patch(owner,clear)).status).toBe(204)
  expect(await payload(await request(owner,'/'+org+'/overview'))).toContainEqual(
    expect.objectContaining({id:epic,startDate:null,dueDate:null,revision:3}),
  )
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
  const overview='/'+id+'/overview'
  await request('dev',path+'/items/'+item+'/subscription','PUT',{following:true})
  expect(await payload(await request('dev',overview))).toMatchObject([{following:true,lastComment:null}])
  expect(await payload(await request('lead',overview))).toMatchObject([{following:false,lastComment:expect.any(String)}])
  expect((await request('dev','/'+id+'/billing')).status).toBe(403)
  const read = async ()=>(await payload<{items:unknown[]}>(await request('lead',path))).items[0]
  expect(await read()).toMatchObject({...change,revision:2})
  const search=async(text:string)=>payload(await request('dev','/'+id+'/search','POST',{text}))
  expect(await search('VERIFY')).toMatchObject({descriptions:[{id:item,excerpt:'Verify docs'}]})
  expect(await search('comment')).toMatchObject({comments:[{id:item,commentId:message.id}]})
  await request('lead',path+'/members','PUT',{member,grant:false})
  expect(await search('comment')).toMatchObject({comments:[]})
  expect(await search('Verify')).toMatchObject({descriptions:[]})
  expect(await search(change.title)).toMatchObject({work:[]})
  await pg.exec('reset role')
  try {
    const topic = 'taskflow:inbox:'+id+':dev'
    const events = await pg.query("select * from realtime.notifications where topic like $1 and event='changed'", ['taskflow:inbox:'+id+':%'])
    // Comment, one idempotent read receipt, then access removal.
    expect(events.rows).toEqual(Array(3).fill({topic,private:true,event:'changed',payload:{}}))
  } finally { await pg.exec('set role taskflow_runtime') }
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
    if(String(url).endsWith('/cancel')){
      cancellation=JSON.parse(String(options?.body))
      return Response.json({...sub,current_end:1})
    }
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
    const cancelled=await payload(await billing('/cancel'))
    expect(cancelled).toMatchObject({stopping:true})
    expect(cancelled).not.toHaveProperty('report')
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
  const documentSignals=async(user:string)=>{
    await pg.exec('reset role')
    try {
      return (await pg.query(
        "select 1 from realtime.notifications where event='documents' and topic=$1 and private and payload='{}'::jsonb",
        ['taskflow:inbox:'+org+':'+user],
      )).rows.length
    }finally{await pg.exec('set role taskflow_runtime')}
  }
  const ownerSignals=await documentSignals('writer')
  const memberSignals=await documentSignals('reader')
  expect(memberSignals).toBeGreaterThan(0)
  const {people:[member]}=await payload<{people:{id:string}[]}>(await request('writer','/'+org))
  expect((await request('writer','/'+org+'/members/'+member.id,'DELETE')).status).toBe(204)
  expect((await request('reader',path)).status).toBe(404)
  expect((await request('reader',path+'/'+input.id)).status).toBe(404)
  expect((await request('reader',path+'/'+input.id+'/history')).status).toBe(404)
  expect((await request('reader',path,'PUT',{...edit,revision:2,body:'Save from a revoked session'})).status).toBe(404)
  expect(await payload(await request('writer',path,'PUT',{...edit,revision:2,body:'Owner-only revision'})))
    .toMatchObject({revision:3})
  expect(await documentSignals('writer')).toBe(ownerSignals+1)
  expect(await documentSignals('reader')).toBe(memberSignals)
})

it('only applies priority automation on new matching tickets and guards rule revisions',async()=>{
  const id=crypto.randomUUID()
  await request('planner','','POST',{id,name:'Flow'})
  const path='/'+id+'/rules'
  const input={revision:0,names:{todo:'Ready',in_progress:'Working',done:'Shipped'},
    labels:[{name:'Regression',group:'Quality'}],rule:{contains:'bug',priority:'high',routeToOwner:true}}
  expect((await request('planner',path,'PUT',{...input,labels:[...input.labels,...input.labels]})).status).toBe(400)
  expect(await payload(await request('planner',path,'PUT',input))).toMatchObject({revision:1})
  expect((await request('planner',path,'PUT',input)).status).toBe(409)
  const base='/'+id+'/projects/'+id
  for(const title of ['BUG in search','Improve navigation']) {
    expect((await request('planner',base+'/items','POST',{title,kind:'ticket',id:crypto.randomUUID()})).ok).toBe(true)
  }
  expect(await payload(await request('planner',base))).toMatchObject({items:[{priority:'high',assignee:'owner'},{priority:'medium',assignee:null}]})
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

it('updates tickets atomically and rolls back stale, cross-project or non-ticket selections',async()=>{
  const org=crypto.randomUUID()
  const projects='/'+org+'/projects'
  const other=crypto.randomUUID()
  const path=projects+'/'+org
  const first=crypto.randomUUID(),second=crypto.randomUUID(),epic=crypto.randomUUID(),foreign=crypto.randomUUID()
  await request('manager','','POST',{id:org,name:'Batch team'})
  await request('manager',projects,'POST',{id:other,name:'Other'})
  for(const id of [first,second,epic,foreign]){
    const url=projects+'/'+(id===foreign?other:org)+'/items'
    expect((await request('manager',url,'POST',{id,kind:id===epic?'epic':'ticket',title:'Ticket '+id})).status).toBe(204)
  }
  const patch=(ids:string[],change:unknown,actor='manager',revision=1)=>request(actor,path+'/items','PATCH',{
    items:ids.map(id=>({id,revision})),change,
  })
  const status={status:'in_review'}
  expect((await patch([first],status,'')).status).toBe(401)
  expect((await patch([first],status,'outsider')).status).toBe(404)
  expect((await patch([first,first],status)).status).toBe(400)
  expect((await patch([first],{...status,userId:'manager'})).status).toBe(400)
  expect((await patch([first],{assignee:crypto.randomUUID()})).status).toBe(400)
  for(const invalid of [foreign,epic,crypto.randomUUID()]){
    expect((await patch([first,invalid],status)).status).toBe(409)
  }
  expect((await patch([first],status)).status).toBe(204)
  expect((await patch([first,second],{priority:'high'})).status).toBe(409)
  expect((await patch([second],status)).status).toBe(204)
  expect((await patch([first,second],{priority:'high'},'manager',2)).status).toBe(204)
  expect((await patch([first,second],{assignee:'owner'},'manager',3)).status).toBe(204)
  const data=await payload<{items:{kind:string}[]}>(await request('manager',path))
  expect(data.items.filter(i=>i.kind==='ticket')).toMatchObject(Array(2).fill({revision:4,status:'in_review',priority:'high',assignee:'owner'}))
})

it('reserves private workspace broadcasts for the corresponding Clerk member even with broad external policies', async()=>{
  const id=crypto.randomUUID()
  await request('reader','','POST',{id,name:'Inbox alerts'})
  await pg.exec('reset role')
  try {
    await pg.exec(`set role authenticated; set test.jwt='{"sub":"reader"}'; set test.topic='taskflow:inbox:${id}:reader'`)
    const messages=async()=> (await pg.query('select * from realtime.messages')).rows
    expect(await messages()).toHaveLength(1)
    await expect(pg.exec("insert into realtime.messages values ('broadcast')")).rejects.toThrow()
    await pg.exec(`set test.topic='taskflow:inbox:${id}:another'`)
    expect(await messages()).toHaveLength(0)
    await pg.exec(`set test.jwt='{"sub":"another"}'`)
    expect(await messages()).toHaveLength(0)
    await pg.exec(`set role anon`)
    expect(await messages()).toHaveLength(0)
    await pg.exec("set test.topic='unrelated'")
    expect(await messages()).toHaveLength(1)
  } finally { await pg.exec('reset role; set role taskflow_runtime') }
})

it('persists personal alerts, scopes preferences and history and rechecks access after revocation',async()=>{
  const org=crypto.randomUUID()
  const owner='alert_owner', member='alert_member'
  const base='/'+org, project=base+'/projects/'+org, feed=base+'/notifications'
  const item=crypto.randomUUID(), issue=project+'/items/'+item
  const history=async(actor:string,suffix='')=>payload<{id:string;kind:string;read:boolean}[]>(await request(actor,feed+suffix))
  await request(owner,'','POST',{id:org,name:'Alerts'})
  expect((await request('',feed)).status).toBe(401)
  expect((await request('other',feed)).status).toBe(404)
  const {code}=await payload<{code:string}>(await request(owner,base+'/invitations','POST',{email:member+'@example.org'}))
  await request(member,'/redeem','POST',{code,confirm:true})
  const {people}=await payload<{people:{id:string}[]}>(await request(owner,base))
  const id=people[0].id
  await request(owner,project+'/members','PUT',{member:id,grant:true})
  await request(owner,project+'/items','POST',{id:item,title:'Write tests',kind:'ticket'})
  const today=(await pg.query<{today:string}>("select (now() at time zone 'Asia/Kolkata')::date::text today")).rows[0].today
  const change={title:'Write tests',description:'Review',status:'in_review',priority:'high',assignee:id,
    dueDate:today,startDate:null,revision:1,labels:[],points:3}
  expect((await request(owner,issue,'PATCH',change)).status).toBe(204)
  const schedule=()=>dispatchAlerts({ORGANIZATIONS_ENABLED:'true',ISSUE_ALERTS_ENABLED:'true'},
    ()=>({db:db as unknown as TaskDatabase,close:async()=>{}}))
  await schedule()
  await schedule()
  const entries=await history(member)
  expect(entries.map(e=>e.kind).sort()).toEqual(['assignment','due','priority','status'])
  expect((await history(member,'?before='+entries[0].id)).length).toBe(3)
  expect(await history(owner)).toEqual([])
  expect((await request(owner,feed+'/read','POST',{ids:[entries[0].id]})).status).toBe(404)
  expect((await request(member,feed+'/read','POST',{ids:[entries[0].id,crypto.randomUUID()]})).status).toBe(404)
  expect((await history(member))[0].read).toBe(false)
  expect((await request(member,feed+'/read','POST',{ids:[entries[0].id]})).status).toBe(204)
  expect((await history(member))[0].read).toBe(true)
  expect((await request(member,feed+'/settings','PUT',{actor:owner,muted:[]})).status).toBe(400)
  expect((await request(member,feed+'/settings','PUT',{muted:['comment','status']})).status).toBe(204)
  expect(await payload(await request(owner,feed+'/settings'))).toMatchObject({muted:[]})
  expect(await payload(await request(member,feed+'/settings'))).toMatchObject({muted:['comment','status']})
  const endpoint='https://fcm.googleapis.com/fcm/send/'+'a'.repeat(60)
  const device=(actor:string,action:string)=>app.request('/api/v1/organizations'+feed+'/push/'+action,{
    method:'POST',headers:{'test-user':actor,'Content-Type':'application/json'},body:JSON.stringify({endpoint}),
  },{ORGANIZATIONS_ENABLED:'true',ISSUE_ALERTS_ENABLED:'true',VAPID_PUBLIC_KEY:'B'+'a'.repeat(86),
    VAPID_PRIVATE_KEY:'a'.repeat(43),VAPID_SUBJECT:'mailto:fixture@example.org'})
  expect(await payload(await device(member,'enable'))).toBe(true)
  expect(await payload(await device(member,'enable'))).toBe(true)
  expect(await payload(await device(owner,'check'))).toBe(false)
  const claim=async()=> (await pg.query<{device:string;watermark:string}>('select device,watermark::text from taskflow_org.claim_push()')).rows
  expect(await claim()).toEqual([])
  const parent=crypto.randomUUID()
  const send=async(actor:string,body:string,reply:string|null=null)=>
    expect((await request(actor,issue+'/comments','POST',{id:actor===member?parent:crypto.randomUUID(),body,parent:reply})).status).toBe(204)
  await send(member,'Ready?')
  await send(owner,'Yes',parent)
  await send(owner,'@['+id+'] review this',parent)
  await send(owner,'Other update')
  expect((await history(member)).map(e=>e.kind).sort()).toEqual(['assignment','due','mention','priority','reply','status'])
  expect((await history(owner)).map(e=>e.kind)).toEqual(['comment'])
  expect((await request(member,feed+'/push/enable','POST',{endpoint:'https://evil.example/test'})).status).toBe(400)
  const jobs=await claim()
  expect(jobs).toHaveLength(1)
  expect(await claim()).toEqual([])
  await pg.query("select taskflow_org.finish_push($1,$2,'sent')",[jobs[0].device,jobs[0].watermark])
  expect(await claim()).toEqual([])
  await send(owner,'@['+id+'] please check')
  await request(owner,project+'/members','PUT',{member:id,grant:false})
  expect(await claim()).toEqual([])
  expect(await payload(await device(member,'disable'))).toBe(false)
  expect(await payload(await device(member,'check'))).toBe(false)
  expect(await history(member)).toEqual([])
  expect((await request(member,feed+'/read','POST',{ids:[entries[1].id]})).status).toBe(404)
})

it('revokes push only for the requesting member and workspace with explicit confirmation',async()=>{
  const first=crypto.randomUUID(), second=crypto.randomUUID()
  const owner='push_owner', member='push_member'
  for(const id of [first,second]) await request(owner,'','POST',{id,name:'Push '+id.slice(0,6)})
  const {code}=await payload<{code:string}>(await request(owner,'/'+first+'/invitations','POST',{email:member+'@example.org'}))
  await request(member,'/redeem','POST',{code,confirm:true})
  const path=(org:string)=>'/'+org+'/notifications'
  const count=async(actor:string,org:string)=>payload(await request(actor,path(org)+'/settings'))
  for(const [actor,org] of [[owner,first],[owner,first],[member,first],[owner,second]]){
    const res=await app.request('/api/v1/organizations'+path(org)+'/push/enable',{
      method:'POST',headers:{'test-user':actor,'Content-Type':'application/json'},
      body:JSON.stringify({endpoint:'https://web.push.apple.com/'+crypto.randomUUID()}),
    },{ORGANIZATIONS_ENABLED:'true',ISSUE_ALERTS_ENABLED:'true',VAPID_PUBLIC_KEY:'B'+'a'.repeat(86),
      VAPID_PRIVATE_KEY:'a'.repeat(43),VAPID_SUBJECT:'mailto:fixture@example.org'})
    expect(await payload(res)).toBe(true)
  }
  const disable=(actor:string,body:unknown)=>request(actor,path(first)+'/push/disable-all','POST',body)
  expect((await disable('',{confirm:true})).status).toBe(401)
  expect((await disable('outside',{confirm:true})).status).toBe(404)
  expect((await disable(owner,{confirm:false})).status).toBe(400)
  expect((await disable(owner,{confirm:true,actor:member})).status).toBe(400)
  expect(await count(owner,first)).toEqual({muted:[],publicKey:null,deviceCount:2})
  expect((await disable(owner,{confirm:true})).status).toBe(204)
  expect(await count(owner,first)).toMatchObject({deviceCount:0})
  expect(await count(owner,second)).toMatchObject({deviceCount:1})
  expect(await count(member,first)).toMatchObject({deviceCount:1})
})

it('only sends a test to a registered workspace browser and limits repeated requests',async()=>{
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const env={
    ORGANIZATIONS_ENABLED:'true', ISSUE_ALERTS_ENABLED:'true',
    VAPID_PUBLIC_KEY:Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url'),
    VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',keys.privateKey)).d,
    VAPID_SUBJECT:'https://example.org/contact',
  }
  const owner='test_sender', org=crypto.randomUUID(), other=crypto.randomUUID()
  for(const id of [org,other]) await request(owner,'','POST',{id,name:'Test '+id.slice(0,6)})
  const endpoint='https://web.push.apple.com/'+crypto.randomUUID()
  const push=(id:string,action:string,body:unknown={endpoint})=>app.request(
    '/api/v1/organizations/'+id+'/notifications/push/'+action,{
      method:'POST',headers:{'test-user':owner,'Content-Type':'application/json'},body:JSON.stringify(body),
    },env)
  const gateway=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(null,{status:201}))
  try {
    expect((await push(org,'test')).status).toBe(404)
    expect((await push(org,'enable')).status).toBe(200)
    expect((await push(other,'test')).status).toBe(404)
    expect((await push(org,'test',{endpoint,actor:'another'})).status).toBe(400)
    expect(gateway).not.toHaveBeenCalled()
    expect(await payload(await push(org,'test'))).toEqual({accepted:true})
    expect((await push(org,'test')).status).toBe(429)
    expect(gateway).toHaveBeenCalledOnce()
    expect(gateway.mock.calls[0][0]).toBe(endpoint)
    expect(gateway.mock.calls[0][1]?.body).toBeUndefined()
    expect(await payload(await request(owner,'/'+org+'/notifications'))).toEqual([])
  } finally { gateway.mockRestore() }
})

it('numbers tickets once per workspace and restricts team grants to the owner',async()=>{
  const org=crypto.randomUUID()
  const path='/'+org
  const project=path+'/projects/'+org
  const call=(actor:string,url:string,body?:unknown)=>app.request('/api/v1/organizations'+path+url,
    {method:body?'POST':'GET',headers:{'test-user':actor,'Content-Type':'application/json'},body:JSON.stringify(body)},
    {ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',WORKSPACE_TEAMS_ENABLED:'true'})
  await request('lead','','POST',{id:org,name:'Planning'})
  const invite=await payload<{code:string}>(await request('lead',path+'/invitations','POST',{email:'engineer@example.org'}))
  await request('engineer','/redeem','POST',{code:invite.code,confirm:true})
  const {people}=await payload<{people:{id:string}[]}>(await request('lead',path))
  const save={action:'save',name:'Engineering',members:[people[0].id]}
  expect((await call('engineer','/teams',save)).status).toBe(403)
  expect((await call('lead','/teams',{...save,members:[crypto.randomUUID()]})).status).toBe(404)
  expect((await call('lead','/teams',save)).status).toBe(204)
  const [{id,revision}]=await payload<{id:string;revision:number}[]>(await call('lead','/teams'))
  const first={kind:'ticket',title:'New ticket',id:crypto.randomUUID()}
  for(let i=0;i<2;i++)await request('lead',project+'/items','POST',first)
  expect(await payload(await call('engineer','/overview'))).toEqual([])
  const grant={action:'grant',id,revision,project:org}
  expect((await call('engineer','/teams',grant)).status).toBe(404)
  expect((await call('lead','/teams',grant)).status).toBe(204)
  await request('engineer',project+'/items','POST',{...first,title:'Second ticket',id:crypto.randomUUID()})
  expect(await payload(await call('engineer','/overview'))).toEqual([
    expect.objectContaining({issueNumber:1,createdByMe:false}),expect.objectContaining({issueNumber:2,createdByMe:true})])
  expect((await call('lead','/teams',{...save,existing:{id,revision},members:[]})).status).toBe(204)
  expect((await call('lead','/teams',grant)).status).toBe(409)
  expect((await call('lead','/teams',{action:'delete',id,revision:2})).status).toBe(204)
})

function workspaceCall(org:string,actor:string,url:string,method='GET',body?:unknown){
  return app.request('/api/v1/organizations/'+org+url,{method,headers:{'test-user':actor,'Content-Type':'application/json'},body:JSON.stringify(body)},
    {ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',WORKSPACE_TEAMS_ENABLED:'true'})
}
it('keeps named views inside their project and rejects duplicate names and foreign access',async()=>{
  const org=crypto.randomUUID()
  await request('publisher','','POST',{id:org,name:'Views'})
  const url='/projects/'+org
  const input={name:'Urgent',layout:{version:1,filters:{search:'',kind:'ticket',priority:'high',status:'',assignee:'',sprint:'',epic:'',sort:'Title'},board:true,grouped:false}}
  expect((await workspaceCall(org,'publisher',url+'/views','POST',input)).status).toBe(204)
  expect((await workspaceCall(org,'publisher',url+'/views','POST',{...input,name:'urgent'})).status).toBe(409)
  const {views}=await payload<{views:{id:string}[]}>(await workspaceCall(org,'publisher',url))
  expect(views).toMatchObject([input])
  const path=url+'/views/'+views[0].id
  expect(await payload(await workspaceCall(org,'publisher','/views'))).toMatchObject({
    items:[{name:'Urgent',projectId:org,id:views[0].id}],next:null,
  })
  expect(await payload(await workspaceCall(org,'publisher',path))).toMatchObject(input)
  expect((await workspaceCall(org,'publisher',url+'/views','POST',{...input,name:'Backlog'})).status).toBe(204)
  const first=await payload<{items:{name:string}[];next:unknown}>(await workspaceCall(org,'publisher','/views?limit=1'))
  expect(first.items).toMatchObject([{name:'Backlog'}])
  expect(first.next).toBeTruthy()
  const second=await payload(await workspaceCall(org,'publisher','/views?'+new URLSearchParams({limit:'1',after:JSON.stringify(first.next)})))
  expect(second).toMatchObject({items:[{name:'Urgent'}],next:null})
  const filtered=await payload(await workspaceCall(org,'publisher','/views?limit=1&search=URGENT'))
  expect(filtered).toMatchObject({items:[{name:'Urgent'}],next:null})
  expect((await workspaceCall(org,'publisher','/views?after=invalid')).status).toBe(400)
  expect((await workspaceCall(org,'publisher','/views?limit=51')).status).toBe(400)

  expect((await workspaceCall(org,'outsider','/views')).status).toBe(404)
  expect((await workspaceCall(org,'outsider',path)).status).toBe(404)
  expect((await workspaceCall(org,'outsider',path,'DELETE')).status).toBe(404)
  expect((await workspaceCall(org,'publisher',path,'DELETE')).status).toBe(204)
  expect((await workspaceCall(org,'publisher',path)).status).toBe(404)
  expect(await payload(await workspaceCall(org,'publisher','/views?search=Urgent'))).toEqual({items:[],next:null})
})
it('protects project updates against stale revisions, invalid states and cross-project links',async()=>{
  const org=crypto.randomUUID(), second=crypto.randomUUID(), ticket=crypto.randomUUID()
  await request('lead','','POST',{id:org,name:'Launch'})
  await request('lead','/'+org+'/projects','POST',{id:second,name:'Other project'})
  const url='/projects/'+org
  await request('lead','/'+org+url+'/items','POST',{id:ticket,kind:'ticket',title:'Improve editor'})
  const input={id:crypto.randomUUID(),kind:'Release',state:'Planned',title:'Initial release',notes:'Notes',tickets:[ticket],date:null,revision:0}
  const put=(project:string,data:unknown)=>workspaceCall(org,'lead','/projects/'+project+'/records','PUT',data)
  expect((await put(second,input)).status).toBe(404)
  expect((await put(org,{...input,state:'Accepted'})).status).toBe(400)
  expect((await put(org,input)).status).toBe(204)
  expect((await put(org,{...input,state:'Shipped',revision:1})).status).toBe(204)
  expect((await put(org,{...input,revision:1})).status).toBe(409)
  expect(await payload(await workspaceCall(org,'lead',url+'/records'))).toEqual([{...input,state:'Shipped',revision:2}])
  expect((await workspaceCall(org,'outsider',url+'/records')).status).toBe(404)
})
it('archives only the last twenty prior workspace document versions',async()=>{
  const org=crypto.randomUUID(), id=crypto.randomUUID()
  await request('writer','','POST',{id:org,name:'Handbook'})
  for(let revision=0;revision<22;revision++){
    const result=await workspaceCall(org,'writer','/documents','PUT',{id,title:'Guide',body:'Draft '+revision,revision})
    expect(result.ok).toBe(true)
  }
  const path='/documents/'+id+'/history'
  expect((await workspaceCall(org,'outsider',path)).status).toBe(404)
  const versions=await payload<{revision:number}[]>(await workspaceCall(org,'writer',path))
  expect(versions.map(v=>v.revision)).toEqual(Array.from({length:20},(_,i)=>21-i))
})

it('counts first observed completions once and hides issue events from outsiders',async()=>{
  const org=crypto.randomUUID(), id=crypto.randomUUID()
  await request('reporter','','POST',{id:org,name:'Metrics'})
  const url='/projects/'+org
  await workspaceCall(org,'reporter',url+'/items','POST',{id,kind:'ticket',title:'Track work'})
  for(const status of ['in_progress','done','todo','done']){
    expect((await workspaceCall(org,'reporter',url+'/items/'+id,'PATCH',{status})).status).toBe(204)
  }
  const feed=await payload<import('../shared/schemas/project-record').ProjectActivity>(await workspaceCall(org,'reporter',url+'/activity'))
  expect(feed.metrics).toMatchObject({completed:1,measured:1,points:0})
  expect(feed.weeks).toEqual([...Array(7).fill({completed:0,points:0,measured:0,hours:null}),feed.metrics])
  expect(feed.recent).toHaveLength(5)
  expect(feed.recent[0]).toMatchObject({mine:true,after:'done',changed:['status']})
  // Backdate only the first completion and start in the isolated fixture.
  await pg.exec('reset role')
  try {
    await pg.query("update public.issue_events set at=at-interval '10 days' where item=$1 and revision<=3",[id])
  } finally {await pg.exec('set role taskflow_runtime')}
  const previous=await payload<import('../shared/schemas/project-record').ProjectActivity>(await workspaceCall(org,'reporter',url+'/activity'))
  expect(previous.weeks[6]).toEqual(feed.metrics)
  expect(previous.metrics.completed).toBe(0)
  expect((await workspaceCall(org,'outsider',url+'/activity')).status).toBe(404)
})

it('creates a ticket with a template body and denies disabled project modules',async()=>{
  const org=crypto.randomUUID()
  await request('tester','','POST',{id:org,name:'Templates'})
  const path='/'+org+'/projects/'+org
  const input={id:crypto.randomUUID(),kind:'ticket',title:'Initial setup',description:'Test all clients'}
  expect((await request('tester',path+'/items','POST',input)).status).toBe(204)
  expect(await payload(await request('tester',path))).toMatchObject({items:[input]})
  expect((await request('tester',path+'/records')).status).toBe(404)
  expect((await request('tester',path+'/activity')).status).toBe(404)
  expect(await payload(await request('tester','/'+org+'/teams'))).toBeNull()
})

it('isolates private spaces, allocates team references and revokes writes on guest downgrade',async()=>{
  const org=crypto.randomUUID()
  const path='/'+org
  const call=(actor:string,url:string,body?:unknown)=>app.request('/api/v1/organizations'+path+url,
    {method:body?url.endsWith('/rules')?'PUT':'POST':'GET',headers:{'test-user':actor,'Content-Type':'application/json'},body:JSON.stringify(body)},
    {ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',WORKSPACE_TEAMS_ENABLED:'true',TEAM_SPACES_ENABLED:'true'})
  await request('lead','','POST',{id:org,name:'Team tests'})
  const invite=await payload<{code:string}>(await request('lead',path+'/invitations','POST',{email:'engineer@example.org'}))
  await request('engineer','/redeem','POST',{code:invite.code,confirm:true})
  const {people}=await payload<{people:{id:string}[]}>(await request('lead',path))
  const members=[people[0].id]
  const save={action:'save',name:'Engineering',members,space:{prefix:'ENG',private:true,guests:[]}}
  expect((await call('lead','/teams',save)).status).toBe(204)
  const [existing]=await payload<{id:string}[]>(await call('engineer','/spaces'))
  const project='/projects/'+existing.id
  const ticket=()=>({kind:'ticket',title:'New ticket',id:crypto.randomUUID()})
  const assigned={...ticket(),title:'Private engineering handoff'}
  expect((await call('engineer',project+'/items',assigned)).status).toBeLessThan(300)
  expect(await payload(await call('lead','/overview'))).toMatchObject([{issueKey:'ENG-1'}])
  async function findHandoff(actor:string) {
    return payload<{work:{title:string}[]}>(await call(actor,'/search',{text:assigned.title}))
  }
  expect((await findHandoff('engineer')).work).toEqual([expect.objectContaining({title:assigned.title})])
  expect((await call('lead','/teams',{...save,name:'Design'})).status).toBe(409)
  expect((await call('lead','/teams',{...save,name:'Design',space:{...save.space,prefix:'DES'}})).status).toBe(204)
  const [design]=await payload<{id:string}[]>(await call('lead','/spaces'))
  const rules='/spaces/'+design.id+'/rules'
  const config={revision:0,names:{todo:'Design queue',in_progress:'In Progress',done:'Done'},labels:[{name:'UX',group:'Team'}],rule:null}
  expect((await call('engineer',rules,config)).status).toBe(403)
  expect((await call('lead',rules,config)).status).toBe(200)
  expect((await call('lead',rules,config)).status).toBe(409)
  expect(await payload(await call('engineer',rules))).toMatchObject({revision:1,names:config.names})
  expect(await payload(await call('engineer','/spaces/'+existing.id+'/rules'))).toMatchObject({revision:0})
  const backlog={...ticket(),backlog:true}
  for(let i=0;i<2;i++)expect((await call('lead','/projects/'+design.id+'/items',backlog)).status).toBeLessThan(300)
  expect(await payload(await call('engineer','/projects/'+design.id))).toMatchObject({items:[{issueKey:'DES-1',status:'backlog'}]})
  expect((await call('outsider','/spaces/'+design.id+'/preview')).status).toBe(404)
  expect((await request('lead',path+project+'/items','PATCH',{items:[{id:assigned.id,revision:1}],change:{assignee:members[0]}})).status).toBe(204)
  expect((await call('lead','/teams',{...save,name:'Engineering renamed',existing:{id:existing.id,revision:1}})).status).toBe(204)
  expect(await payload(await call('lead',project))).toMatchObject({items:[{assignee:members[0]}]})
  const update={...save,existing:{id:existing.id,revision:2},members:[]}
  expect((await call('lead','/teams',update)).status).toBe(204)
  expect(await payload(await call('lead',project))).toMatchObject({items:[{assignee:null}]})
  expect(await payload(await call('engineer','/spaces'))).toEqual([{id:design.id,name:'Design',prefix:'DES',editor:true}])
  expect((await call('engineer','/spaces/'+existing.id+'/preview')).status).toBe(404)
  expect((await findHandoff('engineer')).work).toEqual([])
  expect((await findHandoff('lead')).work).toEqual([expect.objectContaining({title:assigned.title})])
  expect((await call('lead','/teams',{...update,existing:{...update.existing,revision:3},space:{...save.space,guests:members}})).status).toBe(204)
  expect(await payload(await call('engineer','/spaces/'+existing.id+'/preview'))).toMatchObject([{number:1}])
  expect((await call('engineer',project+'/items',ticket())).status).toBe(404)
  const signals=async()=>{
    await pg.exec('reset role')
    try {
      return (await pg.query("select 1 from realtime.notifications where event='project' and topic=$1 and private and payload='{}'::jsonb",['taskflow:inbox:'+org+':engineer'])).rows.length
    } finally { await pg.exec('set role taskflow_runtime') }
  }
  for(const revision of [4,6]){
    const before=await signals()
    expect((await call('lead','/teams',{...update,existing:{id:existing.id,revision}})).status).toBe(204)
    expect(await signals()).toBe(before+1)
    expect((await call('engineer','/spaces/'+existing.id+'/preview')).status).toBe(404)
    expect((await call('engineer',project)).status).toBe(404)
    expect((await call('lead',project+'/items',ticket())).ok).toBe(true)
    expect(await signals()).toBe(before+1)
    if(revision===4){
      expect((await call('lead','/teams',{...update,existing:{id:existing.id,revision:5},space:{...save.space,private:false}})).status).toBe(204)
      expect((await call('engineer','/spaces/'+existing.id+'/preview')).ok).toBe(true)
    }
  }
})

it('limits workflow managers to their team and filters contributions by both memberships',async()=>{
  const org=crypto.randomUUID()
  const path='/'+org
  const call=(actor:string,url:string,body?:unknown,method?:string)=>app.request('/api/v1/organizations'+path+url,
    {method:method??(body?url.includes('/items/')?'PATCH':url.endsWith('/rules')?'PUT':'POST':'GET'),headers:{'test-user':actor,'Content-Type':'application/json'},body:JSON.stringify(body)},
    {ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',WORKSPACE_TEAMS_ENABLED:'true',TEAM_SPACES_ENABLED:'true'})
  await request('lead','','POST',{id:org,name:'Team tests'})
  const invite=await payload<{code:string}>(await request('lead',path+'/invitations','POST',{email:'engineer@example.org'}))
  await request('engineer','/redeem','POST',{code:invite.code,confirm:true})
  const {people}=await payload<{people:{id:string}[]}>(await request('lead',path))
  const members=[people[0].id]
  const save={action:'save',name:'Engineering',members,space:{prefix:'ENG',private:true,guests:[]}}
  const manager={...save,space:{...save.space,managers:members}}
  expect((await call('lead','/teams',{...manager,members:[]})).status).toBe(404)
  expect((await call('lead','/teams',manager)).status).toBe(204)
  expect((await call('lead','/teams',{...save,name:'Design',space:{...save.space,prefix:'DES'}})).status).toBe(204)
  const [design,eng]=await payload<{id:string}[]>(await call('lead','/spaces'))
  const config={requireResolved:true,revision:0,names:{todo:'Queue',in_progress:'Doing',done:'Done'},labels:[],rule:null}
  const rules='/spaces/'+eng.id+'/rules'
  expect((await call('engineer',rules,config)).status).toBe(200)
  expect((await call('engineer','/spaces/'+design.id+'/rules',config)).status).toBe(403)
  const general='/projects/'+org
  expect((await request('lead',path+general+'/members','PUT',{member:members[0],grant:true})).status).toBe(204)
  for(const team of [eng,design]){
    const ticket={kind:'ticket',title:'Team ticket',id:crypto.randomUUID()}
    const url='/projects/'+team.id+'/items'
    expect((await call('lead',url,ticket)).status).toBeLessThan(300)
    const edit={title:ticket.title,description:'',priority:'medium',points:null,startDate:null,dueDate:null,status:'todo',assignee:null,labels:[],revision:1,linkedProject:org}
    const item=url+'/'+ticket.id
    expect((await call('engineer',item,edit)).status).toBe(403)
    expect((await call('lead',item,{...edit,linkedProject:design.id})).status).toBe(404)
    expect((await call('lead',item,edit)).status).toBe(204)
    expect((await call('lead',item,{...edit,linkedProject:null})).status).toBe(409)
  }
  expect(await payload(await call('engineer',general))).toMatchObject({contributions:[{key:'DES-1'},{key:'ENG-1'}]})
  const project='/projects/'+eng.id
  const {items:[parent]}=await payload<{items:{id:string;revision:number}[]}>(await call('lead',project))
  const child={id:crypto.randomUUID(),kind:'ticket',title:'Check output'}
  const url=project+'/items'
  await call('lead',url,child)
  const edit={title:child.title,description:'',priority:'medium',points:null,startDate:null,dueDate:null,status:'todo',assignee:null,labels:[],revision:1,parentId:parent.id}
  expect((await call('lead',url+'/'+child.id,edit)).status).toBe(204)
  const finish={status:'done',revision:parent.revision}
  expect((await call('lead',url+'/'+parent.id,finish)).status).toBe(409)
  const batch={items:[{id:parent.id,revision:parent.revision}],change:{status:'done'}}
  expect((await call('lead',url,batch,'PATCH')).status).toBe(409)
  batch.items.push({id:child.id,revision:2})
  expect((await call('lead',url,batch,'PATCH')).status).toBe(204)
  expect((await call('lead','/teams',{...save,existing:{id:eng.id,revision:1},members:[],space:{...save.space,guests:members}})).status).toBe(204)
  expect(await payload(await call('engineer',general))).toMatchObject({contributions:[{key:'DES-1'}]})
  expect((await call('lead','/teams',{...save,existing:{id:eng.id,revision:2}})).status).toBe(204)
  expect((await call('engineer',rules,{...config,revision:1})).status).toBe(403)
})

it('scopes lanes to the team and only links open duplicates inside that team',async()=>{
  const org=crypto.randomUUID()
  await request('planner','','POST',{id:org,name:'Product'})
  const call=(path:string,method='GET',body?:unknown)=>app.request('/api/v1/organizations/'+org+path,
    {method,headers:{'test-user':'planner','Content-Type':'application/json'},body:JSON.stringify(body)},
    {ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',WORKSPACE_TEAMS_ENABLED:'true',TEAM_SPACES_ENABLED:'true'})
  await call('/teams','POST',{action:'save',name:'Testing',members:[],space:{prefix:'QA',private:true,guests:[]}})
  const [team]=await payload<{id:string}[]>(await call('/spaces'))
  const path='/projects/'+team.id
  const rules='/spaces/'+team.id+'/rules'
  const lane=crypto.randomUUID()
  const config={revision:0,names:{todo:'Queue',in_progress:'Doing',done:'Done'},labels:[],rule:null,
    lanes:[{id:lane,name:'Testing',base:'in_review',color:'sky'}]}
  expect((await call(rules,'PUT',config)).status).toBe(200)
  const [source,target,foreign]=Array.from({length:3},()=>crypto.randomUUID())
  for(const id of [source,target,foreign]){
    expect((await call((id===foreign?'/projects/'+org:path)+'/items','POST',{id,title:'Review item',kind:'ticket'})).status).toBe(204)
  }
  const url=path+'/items/'+source
  expect((await call(url,'PATCH',{status:'done',lane,revision:1})).status).toBe(409)
  expect((await call(path+'/items','PATCH',{items:[{id:source,revision:1}],change:{status:'in_review',lane}})).status).toBe(204)
  expect(await payload(await call('/overview'))).toEqual(expect.arrayContaining([
    expect.objectContaining({id:source,team:true,advanced:true,lane,laneName:'Testing',revision:2}),
    expect.objectContaining({id:foreign,team:false,laneName:null}),
  ]))
  expect((await call(rules,'PUT',{...config,revision:1,lanes:[]})).status).toBe(409)
  const duplicate=(id:string)=>call(url+'/duplicate','PUT',{target:id,revision:2})
  expect((await duplicate(foreign)).status).toBe(404)
  expect((await duplicate(source)).status).toBe(409)
  expect((await duplicate(target)).status).toBe(204)
  const read=async()=>(await payload<{items:{id:string}[]}>(await call(path))).items.find(i=>i.id===source)
  expect(await read()).toMatchObject({duplicateOf:target,lane:null,status:'cancelled'})
  expect((await call(url,'PATCH',{status:'todo',revision:3})).status).toBe(204)
  expect(await read()).toMatchObject({duplicateOf:null,status:'todo'})
})

it('closes a cycle only with a current revision and complete rollover selection',async()=>{
  const org=crypto.randomUUID()
  await request('planner','','POST',{id:org,name:'Studio'})
  const path='/'+org+'/projects/'+org
  const [source,target,...tickets]=Array.from({length:4},()=>crypto.randomUUID())
  for(const id of [source,target,...tickets]){
    await request('planner',path+'/items','POST',{id,title:'Cycle work',kind:tickets.includes(id)?'ticket':'sprint'})
    if(tickets.includes(id))await request('planner',path+'/assignment','PUT',{ticket:id,field:'sprint',target:source})
  }
  const call=(user:string,suffix:string,body?:unknown)=>app.request('/api/v1/organizations'+path+suffix,{
    method:body?'PUT':'GET',headers:{'test-user':user,'Content-Type':'application/json'},body:JSON.stringify(body),
  },{ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',CYCLE_HISTORY_ENABLED:'true'})
  const close=(ids:string[],closeRevision:number)=>call('planner','/rollover',{source,target,tickets:ids,closeRevision})
  expect(await payload(await call('planner','/planning'))).toMatchObject({cycleHistory:[]})
  expect((await close(tickets.slice(1),1)).status).toBe(409)
  expect((await close(tickets,2)).status).toBe(409)
  expect(await payload(await call('planner','/planning'))).toMatchObject({cycleHistory:[]})
  expect((await close(tickets,1)).status).toBe(204)
  expect((await close(tickets,1)).status).toBe(409)
  expect(await payload(await call('planner','/planning'))).toMatchObject({
    cycleHistory:[{source,target,completed:0,moved:2,cancelled:0}],
  })
  expect((await call('outsider','/planning')).status).toBe(404)
  const {items}=await payload<{items:unknown[]}>(await request('planner',path))
  expect(items).toContainEqual(expect.objectContaining({id:source,status:'done'}))
  for(const id of tickets)expect(items).toContainEqual(expect.objectContaining({id,sprint:target}))
})

it('limits content searches to the authenticated workspace and treats wildcards literally',async()=>{
  const id=crypto.randomUUID()
  const other=crypto.randomUUID()
  for(const org of [id,other]) await request('searcher','','POST',{id:org,name:'Search '+org.slice(0,6)})
  const find=(text:string,user='searcher',org=id)=>request(user,'/'+org+'/search','POST',{text})
  expect((await find('foo','')).status).toBe(401)
  expect((await find('foo','outside')).status).toBe(404)
  for(const text of [' ','x','x'.repeat(101),'x\0y'])expect((await find(text)).status).toBe(400)
  const doc={id:crypto.randomUUID(),title:'Engineering',body:'a'.repeat(500)+'50%_OFF',revision:0}
  expect((await request('searcher','/'+id+'/documents','PUT',doc)).ok).toBe(true)
  expect(await payload(await find('engineering'))).toMatchObject({documents:[{id:doc.id,title:'Engineering'}]})
  expect(await payload(await find('%_off'))).toMatchObject({documents:[{id:doc.id,excerpt:'a'.repeat(34)+'50%_OFF'}]})
  expect(await payload(await find('%%'))).toMatchObject({documents:[]})
  expect(await payload(await find('off','searcher',other))).toMatchObject({documents:[]})
})

it('paginates only the selected search category and retains workspace authorization',async()=>{
  const org=crypto.randomUUID()
  const other=crypto.randomUUID()
  const user='content-pager'
  for(const id of [org,other]) await request(user,'','POST',{id,name:'Archive '+id.slice(0,6)})
  for(let index=0;index<21;index++){
    const path='/'+org+'/documents'
    const input={id:crypto.randomUUID(),title:'Quarterly archive',body:'Budget briefing',revision:0}
    expect((await request(user,path,'PUT',input)).ok).toBe(true)
  }
  const path='/'+org+'/search'
  const text='archive'
  const first=await payload<{documents:{id:string}[];more:string[]}>(await request(user,path,'POST',{text}))
  expect(first.documents).toHaveLength(20)
  expect(first.more).toEqual(['documents'])
  const input={text,pagination:{category:'documents',page:2}}
  const second=await payload<{documents:{id:string}[];projects:unknown[];more:string[]}>(await request(user,path,'POST',input))
  expect(second.documents).toHaveLength(1)
  expect(second.projects).toEqual([])
  expect(second.more).toEqual([])
  expect(first.documents.some(doc=>doc.id===second.documents[0].id)).toBe(false)
  expect((await request('outsider',path,'POST',input)).status).toBe(404)
  expect(await payload(await request(user,'/'+other+'/search','POST',input))).toMatchObject({documents:[],more:[]})
  expect((await request(user,path,'POST',{...input,pagination:{...input.pagination,page:11}})).status).toBe(400)
})

const schedulerEnv={ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',WORKSPACE_TEAMS_ENABLED:'true',TEAM_SPACES_ENABLED:'true',PROJECT_SCHEDULES_ENABLED:'true'}
const tick=(recordHistory=false)=>dispatchSchedules({...schedulerEnv,CYCLE_HISTORY_ENABLED:String(recordHistory),CYCLE_COMMITMENTS_ENABLED:String(recordHistory)},()=>({db:db as unknown as TaskDatabase,close:async()=>{}}))
async function scheduleFixture(){
  const org=crypto.randomUUID()
  const actor='scheduler-'+org
  await request(actor,'','POST',{id:org,name:'Scheduled work'})
  const path='/'+org+'/projects/'+org
  const call=(method='GET',body?:unknown,who=actor,suffix='')=>app.request('/api/v1/organizations'+path+'/schedules'+suffix,
    {method,headers:{'test-user':who,'Content-Type':'application/json'},body:JSON.stringify(body)},schedulerEnv)
  const today=new Date().toISOString().slice(0,10)
  const input={id:crypto.randomUUID(),kind:'ticket',title:'Check alerts',interval:7,next:today}
  return {actor,path,call,today,input}
}

it('gates schedules, rejects spoofed owners and creates each due issue once',async()=>{
  const {actor,path,call,input,today}=await scheduleFixture()
  expect((await request(actor,path+'/schedules')).status).toBe(404)
  expect((await call('POST',input,'outsider')).status).toBe(404)
  expect((await call('POST',{...input,actor})).status).toBe(400)
  expect((await call('POST',{...input,next:shiftDay(today,-1)})).status).toBe(400)
  expect((await call('POST',input)).status).toBe(204)
  expect((await call('POST',input)).status).toBe(409)
  await pg.exec('reset role')
  try{await pg.query('update project_schedules set next_date=$1 where id=$2',[shiftDay(today,-28),input.id])}
  finally{await pg.exec('set role taskflow_runtime')}
  await tick()
  await tick()
  const [row]=await payload<Schedule[]>(await call())
  expect(row.next).toBe(shiftDay(today,7))
  expect(row.history).toHaveLength(1)
  expect((await payload<{items:unknown[]}>(await request(actor,path))).items).toMatchObject([{id:row.previous,title:input.title+' · '+today}])
  expect((await call('DELETE',undefined,'outsider','/'+input.id)).status).toBe(404)
  expect((await call('DELETE',undefined,actor,'/'+input.id)).status).toBe(204)
  expect(await payload(await call())).toEqual([])
})

it('rolls only unfinished tickets from the previous scheduled sprint and records progress',async()=>{
  const {actor,path,call,input,today}=await scheduleFixture()
  const cycle={...input,kind:'sprint'}
  expect((await call('POST',{...cycle,interval:1})).status).toBe(400)
  expect((await call('POST',cycle)).status).toBe(204)
  expect((await call('POST',{...cycle,id:crypto.randomUUID()})).status).toBe(409)
  await tick(true)
  const [first]=await payload<Schedule[]>(await call())
  for(const status of ['todo','done','cancelled']){
    const id=crypto.randomUUID()
    await request(actor,path+'/items','POST',{id,kind:'ticket',title:status})
    await request(actor,path+'/assignment','PUT',{ticket:id,field:'sprint',target:first.previous})
    if(status!=='todo')expect((await request(actor,path+'/items/'+id,'PATCH',{status,revision:1})).status).toBe(204)
  }
  // Advance the fixture schedule only, inside this in-memory test database.
  await pg.exec('reset role')
  try{await pg.query('update project_schedules set next_date=$1 where id=$2',[today,input.id])}
  finally{await pg.exec('set role taskflow_runtime')}
  await tick(true)
  const [second]=await payload<Schedule[]>(await call())
  expect(second.history[0]).toMatchObject({moved:1,completed:1})
  const plan=await app.request('/api/v1/organizations'+path+'/planning',{headers:{'test-user':actor}},
    {...schedulerEnv,CYCLE_HISTORY_ENABLED:'true',CYCLE_COMMITMENTS_ENABLED:'true'})
  expect(await payload(plan)).toMatchObject({
    cycleHistory:[{source:first.previous,target:second.previous,moved:1,completed:1,cancelled:1,
      scope:{committed:0,committedPoints:0,added:3,removed:0}}],
    cycleScopes:{[second.previous!]:{committed:1,committedPoints:0,added:0,removed:0}},
  })
  const {items}=await payload<{items:unknown[]}>(await request(actor,path))
  expect(items).toContainEqual(expect.objectContaining({id:first.previous,status:'done'}))
  expect(items).toContainEqual(expect.objectContaining({id:second.previous,startDate:today,dueDate:shiftDay(today,6)}))
  expect(items).toContainEqual(expect.objectContaining({title:'todo',sprint:second.previous}))
})

it('allows a single project lead record and validates initiative editors',async()=>{
  const org=crypto.randomUUID()
  await request('director','','POST',{id:org,name:'Outcomes'})
  const put=(body:unknown)=>workspaceCall(org,'director','/projects/'+org+'/records','PUT',body)
  const input={id:crypto.randomUUID(),title:'Project lead',kind:'Leadership',state:'Assigned',lead:'owner',revision:0,date:null,notes:'',tickets:[]}
  expect((await put(input)).ok).toBe(true)
  expect((await put({...input,id:crypto.randomUUID()})).status).toBe(409)
  const initiative={...input,id:crypto.randomUUID(),title:'Launch plan',kind:'Initiative',state:'Planned'}
  expect((await put({...initiative,lead:crypto.randomUUID()})).status).toBe(400)
  expect((await put(initiative)).ok).toBe(true)
})

it('lists authorized initiatives across projects with scoped progress, filters and continuation',async()=>{
  const org=crypto.randomUUID(),second=crypto.randomUUID()
  const owner='initiative-owner',editor='initiative-editor'
  await request(owner,'','POST',{id:org,name:'Initiative workspace'})
  const call=(actor:string,path:string,method='GET',body?:unknown)=>workspaceCall(org,actor,path,method,body)
  expect((await call(owner,'/projects','POST',{id:second,name:'Platform'})).status).toBe(201)
  const ticket=crypto.randomUUID()
  expect((await call(owner,'/projects/'+org+'/items','POST',{id:ticket,kind:'ticket',title:'Ship support'})).status).toBe(204)
  expect((await call(owner,'/projects/'+org+'/items/'+ticket,'PATCH',{status:'done',revision:1})).status).toBe(204)
  const first={id:crypto.randomUUID(),kind:'Initiative',title:'Public launch',state:'In progress',revision:0,date:'2027-01-12',notes:'Internal context',tickets:[ticket]}
  const later={...first,id:crypto.randomUUID(),title:'Platform migration',state:'Planned',date:null,tickets:[]}
  expect((await call(owner,'/projects/'+org+'/records','PUT',first)).ok).toBe(true)
  expect((await call(owner,'/projects/'+second+'/records','PUT',later)).ok).toBe(true)
  const {code}=await payload<{code:string}>(await request(owner,'/'+org+'/invitations','POST',{email:editor+'@example.org'}))
  await request(editor,'/redeem','POST',{code,confirm:true})
  const {people:[member]}=await payload<{people:{id:string}[]}>(await request(owner,'/'+org))
  expect((await call(owner,'/projects/'+org+'/members','PUT',{member:member.id,grant:true})).status).toBe(204)
  const response=await call(owner,'/initiatives?limit=1')
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  const page=await payload<{items:unknown[];next:string}>(response)
  expect(page.items).toEqual([{
    id:first.id,title:first.title,state:first.state,date:first.date,projectId:org,project:'General',linked:1,completed:1,
  }])
  expect(await payload(await call(owner,'/initiatives?limit=1&after='+encodeURIComponent(page.next)))).toMatchObject({
    items:[{id:later.id,linked:0,completed:0}],next:null,
  })
  expect(await payload(await call(owner,'/initiatives?search=PLATFORM&state=Planned'))).toMatchObject({items:[{id:later.id}]})
  expect(await payload(await call(editor,'/initiatives'))).toMatchObject({items:[{id:first.id}],next:null})
  expect(await payload(await call(editor,'/initiatives?search=migration'))).toEqual({items:[],next:null})
  expect((await call('initiative-outsider','/initiatives')).status).toBe(404)
  expect((await call('','/initiatives')).status).toBe(401)
  expect((await call(owner,'/initiatives?after=broken')).status).toBe(400)
})

it('rolls back issue creation when saving the schedule cursor fails and safely retries',async()=>{
  const {call,input,actor,path}=await scheduleFixture()
  expect((await call('POST',input)).status).toBe(204)
  await pg.exec('reset role; revoke update(next_date) on project_schedules from taskflow_runtime; set role taskflow_runtime')
  try{
    await expect(tick()).rejects.toThrow('Some project schedules could not run')
    expect((await payload<{items:unknown[]}>(await request(actor,path))).items).toEqual([])
    expect((await payload<Schedule[]>(await call()))[0].history).toEqual([])
  }finally{
    await pg.exec('reset role; grant update(next_date) on project_schedules to taskflow_runtime; set role taskflow_runtime')
  }
  await tick()
  expect((await payload<Schedule[]>(await call()))[0].history).toHaveLength(1)
})

it('scopes HTTP MCP discovery and read tools to the authenticated project',async()=>{
  const org=crypto.randomUUID()
  const path='/'+org+'/projects/'+org
  const id=crypto.randomUUID()
  await request('planner','','POST',{id:org,name:'Planning'})
  expect((await request('planner',path+'/items','POST',{id,kind:'ticket',title:'Build search'})).status).toBe(204)
  const rpc=(method:string,params={},actor='planner')=>request(actor,path+'/mcp','POST',{jsonrpc:'2.0',id:1,method,params})
  expect((await rpc('tools/list',{},'')).status).toBe(401)
  const crossOrigin = await app.request('/api/v1/organizations'+path+'/mcp',{
    method:'POST',headers:{'test-user':'planner',Origin:'https://untrusted.example'},
  },{ORGANIZATIONS_ENABLED:'true'})
  expect(crossOrigin.status).toBe(403)
  expect((await rpc('tools/list',{},'outsider')).status).toBe(404)
  expect((await request('planner',path+'/mcp')).status).toBe(405)
  expect(await (await rpc('initialize',{protocolVersion:'2025-06-18'})).json()).toMatchObject({result:{protocolVersion:'2025-06-18'}})
  expect((await request('planner',path+'/mcp','POST',{jsonrpc:'2.0',method:'notifications/initialized'})).status).toBe(202)
  const list=await (await rpc('tools/list')).text()
  expect(list).toContain('get_project_plan')
  expect(list).not.toContain('create_issue')
  const call=(name:string,args={})=>rpc('tools/call',{name,arguments:args})
  expect(await (await call('list_project_work',{query:'SEARCH'})).text()).toContain(id)
  expect(await (await call('list_project_work',{resolution:'clear'})).text()).toContain(id)
  expect(await (await call('list_project_work',{resolution:'blocked'})).text()).not.toContain(id)
  expect(await (await call('get_project_item',{id})).text()).toContain('Build search')
  expect(await (await call('get_project_item',{id:crypto.randomUUID()})).json()).toMatchObject({result:{isError:true}})
  expect(await (await call('get_project_plan')).text()).toContain('counts')
  for(const response of [await call('create_issue'),await call('list_project_work',{projectId:org})]){
    expect(await response.json()).toMatchObject({error:{code:-32602}})
  }
})

it('shares intake decisions under project access and rolls back stale selections',async()=>{
  const org=crypto.randomUUID()
  const path='/'+org+'/projects/'+org
  const id=crypto.randomUUID()
  const actor='intake-owner'
  await request(actor,'','POST',{id:org,name:'Intake'})
  await request(actor,path+'/items','POST',{id,kind:'ticket',title:'Review intake'})
  const env={...schedulerEnv,ISSUE_INTAKE_ENABLED:'true'}
  const api=async(url:string,body?:unknown,user=actor)=>app.request('/api/v1/organizations'+url,{
    method:body?'PATCH':'GET',headers:{'test-user':user,'Content-Type':'application/json'},body:JSON.stringify(body),
  },env)
  const list=()=>api('/'+org+'/overview').then(res=>payload<{revision:number;snoozedUntil:string|null}[]>(res))
  const patch=(revision:number,triage:string)=>({items:[{id,revision}],change:{triage}})
  const initial=(await list())[0].revision
  const accept=patch(initial,'accept')
  expect((await request(actor,path+'/items','PATCH',accept)).status).toBe(404)
  expect((await api(path+'/items',accept,'outsider')).status).toBe(404)
  expect((await api(path+'/items',patch(initial,'unknown'))).status).toBe(400)
  expect((await api(path+'/items',{...accept,items:[...accept.items,{id:crypto.randomUUID(),revision:1}]})).status).toBe(409)
  expect((await api(path+'/items',accept)).status).toBe(204)
  expect((await api(path+'/items',accept)).status).toBe(409)
  expect(await list()).toMatchObject([{triageAccepted:true,snoozedUntil:null,assignee:null,status:'todo'}])
  expect(await payload(await api(path))).toMatchObject({items:[{triageAccepted:true}]})
  expect((await api(path+'/items',patch(initial+1,'snooze'))).status).toBe(204)
  const [row]=await list()
  expect(row).toMatchObject({triageAccepted:false})
  expect(Math.abs(Date.parse(row.snoozedUntil!)-Date.now()-86400000)).toBeLessThan(30000)
  expect((await api(path+'/items',patch(initial+2,'restore'))).status).toBe(204)
  expect(await list()).toMatchObject([{triageAccepted:false,snoozedUntil:null}])
  expect((await api(path+'/items',{items:[{id,revision:initial+3}],change:{assignee:'owner'}})).status).toBe(204)
  expect((await api(path+'/items',patch(initial+4,'snooze'))).status).toBe(409)
})

it('restricts append-only metadata to the workspace owner',async()=>{
  const id=crypto.randomUUID()
  await request('audit-owner','','POST',{id,name:'Confidential name'})
  const read=(actor:string)=>app.request('/api/v1/organizations/'+id+'/audit',
    {headers:{'test-user':actor}},{ORGANIZATIONS_ENABLED:'true',WORKSPACE_EVENTS_ENABLED:'true'})
  const events=await payload<{operation:string}[]>(await read('audit-owner'))
  expect(events).toContainEqual(expect.objectContaining({operation:'INSERT',resource:'organizations'}))
  expect(JSON.stringify(events)).not.toContain('Confidential name')
  expect((await read('outsider')).status).toBe(404)
  expect((await pg.query('select * from workspace_audit')).rows).toHaveLength(0)
  await expect(pg.exec('delete from workspace_audit')).rejects.toThrow()
})

it('records a subscription check once and only for the linked mode',async()=>{
  const id=crypto.randomUUID()
  await request('billing-owner','','POST',{id,name:'Receipt scope'})
  await pg.exec('reset role')
  try {
    await pg.query("insert into organization_billing(org_id,mode,subscription) values ($1,'test','sub_receiptTest')",[id])
  }finally{await pg.exec('set role taskflow_runtime')}
  for(const mode of ['live','test','test']){
    await pg.query("select public.record_subscription_check($1,'sub_receiptTest','digest','active',1,123::bigint)",[mode])
  }
  await expect(pg.query('select * from billing_receipts')).rejects.toThrow()
  await pg.exec('reset role')
  try {
    expect((await pg.query('select mode from billing_receipts where org_id=$1',[id])).rows).toEqual([{mode:'test'}])
  }finally{await pg.exec('set role taskflow_runtime')}
})

it('retries a failed Razorpay lookup and records a redelivered payment only once',async()=>{
  const org=crypto.randomUUID()
  const subscription='sub_webhookReceipt'
  const plan='plan_webhookFixture'
  const env={
    WORKSPACE_EVENTS_ENABLED:'true',RAZORPAY_MODE:'test',
    RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture',
    RAZORPAY_PLAN_ID:plan,RAZORPAY_WEBHOOK_SECRET:randomBytes(32).toString('hex'),
  }
  expect((await request('webhook-owner','','POST',{id:org,name:'Webhook receipts'})).status).toBe(201)
  await pg.exec('reset role')
  try {
    await pg.query("insert into organization_billing(org_id,mode,subscription) values ($1,'test',$2)",[org,subscription])
  }finally{await pg.exec('set role taskflow_runtime')}
  const paidUntil=Math.floor(Date.now()/1000)+86400
  const provider=vi.fn(async()=>Response.json({
    id:subscription,plan_id:plan,status:'active',paid_count:1,current_end:paidUntil,quantity:1,total_count:annualCycles,
  })).mockResolvedValueOnce(new Response(null,{status:503}))
  const body=JSON.stringify({
    event:'subscription.charged',payload:{subscription:{entity:{id:subscription,plan_id:plan,status:'pending'}}},
  })
  const signature=createHmac('sha256',env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex')
  const post=()=>app.request('/api/v1/webhooks/razorpay',{
    method:'POST',body,headers:{'X-Razorpay-Signature':signature},
  },env)
  const receipts=async()=>{
    await pg.exec('reset role')
    try {
      return (await pg.query('select mode,state,paid_count,paid_until::int from billing_receipts where org_id=$1',[org])).rows
    }finally{await pg.exec('set role taskflow_runtime')}
  }
  vi.stubGlobal('fetch',provider)
  try {
    expect((await post()).status).toBe(502)
    expect(await receipts()).toEqual([])
    expect((await post()).status).toBe(204)
    expect((await post()).status).toBe(204)
    expect(provider).toHaveBeenCalledTimes(3)
    expect(await receipts()).toEqual([{mode:'test',state:'active',paid_count:1,paid_until:paidUntil}])
    const audit=await app.request('/api/v1/organizations/'+org+'/audit',
      {headers:{'test-user':'webhook-owner'}},{ORGANIZATIONS_ENABLED:'true',WORKSPACE_EVENTS_ENABLED:'true'})
    const events=await payload<{resource:string;operation:string}[]>(audit)
    expect(events.filter(event=>event.resource==='subscription')).toEqual([expect.objectContaining({operation:'active'})])
  }finally{vi.unstubAllGlobals()}
})

it('refreshes only the owner and editors for private issue writes with content-free broadcasts', async () => {
  const id = crypto.randomUUID()
  const path = '/' + id + '/projects/' + id
  await request('lead', '', 'POST', { id, name: 'Private sync' })
  for (const user of ['dev', 'observer']) {
    const { code } = await payload<{code:string}>(await request('lead', '/' + id + '/invitations', 'POST', { email: user + '@example.org' }))
    expect((await request(user, '/redeem', 'POST', { code, confirm: true })).ok).toBe(true)
    if (user === 'dev') {
      const { people } = await payload<{people:{id:string}[]}>(await request('lead', '/' + id))
      await request('lead', path + '/members', 'PUT', {member: people[0].id, grant: true})
    }
  }
  const prefix = 'taskflow:inbox:' + id + ':'
  async function signals() {
    await pg.exec('reset role')
    try {
      return (await pg.query<{topic:string}>("select * from realtime.notifications where topic like $1 and event='project' order by topic", [prefix + '%'])).rows
    } finally { await pg.exec('set role taskflow_runtime') }
  }
  const before = (await signals()).length
  expect((await request('dev', path + '/items', 'POST', { id: crypto.randomUUID(), kind: 'ticket', title: 'Private issue' })).ok).toBe(true)
  const events = await signals()
  expect(events.length).toBeGreaterThan(before)
  expect(new Set(events.map(row => row.topic))).toEqual(new Set([prefix + 'lead', prefix + 'dev']))
  for (const row of events) expect(row).toMatchObject({payload:{}, private:true})
})

it('routes once to an editable team and protects owner routes from guests and delegated managers',async()=>{
  const org=crypto.randomUUID()
  const root='/'+org
  const call=(user:string,path:string,body?:unknown)=>app.request('/api/v1/organizations'+root+path,{
    method:body?path.endsWith('/rules')?'PUT':'POST':'GET',
    headers:{'test-user':user,'Content-Type':'application/json'},body:JSON.stringify(body),
  },{ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',WORKSPACE_TEAMS_ENABLED:'true',TEAM_SPACES_ENABLED:'true'})
  await request('lead','','POST',{id:org,name:'Route test'})
  const {code}=await payload<{code:string}>(await request('lead',root+'/invitations','POST',{email:'router@example.org'}))
  await request('router','/redeem','POST',{code,confirm:true})
  const {people}=await payload<{people:{id:string}[]}>(await request('lead',root))
  const members=[people[0].id]
  for(const prefix of ['APP','OPS','SEC']){
    const restricted=prefix==='SEC'
    expect((await call('lead','/teams',{action:'save',name:prefix,members:restricted?[]:members,
      space:{prefix,private:true,guests:restricted?members:[],managers:prefix==='APP'?members:[]}})).status).toBe(204)
  }
  const [appTeam,ops,sec]=await payload<{id:string}[]>(await call('lead','/spaces'))
  const rules='/spaces/'+appTeam.id+'/rules'
  const config={revision:0,names:{todo:'Queue',in_progress:'Doing',done:'Done'},labels:[],rule:null}
  const route={field:'title',value:'outage',destination:ops.id}
  const routes=[{field:'label',value:'Risk',destination:sec.id},route]
  for(const destination of [org,appTeam.id,crypto.randomUUID()])
    expect((await call('lead',rules,{...config,routes:[{...route,destination}]})).status).toBe(400)
  expect((await call('lead',rules,{...config,routes})).status).toBe(200)
  expect((await call('router',rules,{...config,revision:1,routes:[]})).status).toBe(403)
  expect(await payload(await call('router',rules,{...config,revision:1}))).not.toHaveProperty('routes')
  expect(await payload(await call('lead',rules))).toMatchObject({routes})
  const source='/projects/'+appTeam.id
  const target='/projects/'+ops.id
  expect(await payload(await call('router',source))).toMatchObject({rules:{routes:[route]}})
  expect((await call('lead','/spaces/'+ops.id+'/rules',{...config,rule:{contains:'outage',priority:'high'},
    routes:[{...route,destination:appTeam.id}]})).status).toBe(200)
  const ticket={kind:'ticket',title:'API OUTAGE',id:crypto.randomUUID(),labels:['risk'],description:'Details',backlog:true}
  for(const expectedTeam of [undefined,sec.id])
    expect((await call('router',source+'/items',{...ticket,expectedTeam})).status).toBe(409)
  for(let i=0;i<2;i++)
    expect((await call('router',source+'/items',{...ticket,expectedTeam:ops.id})).status).toBe(204)
  expect(await payload(await call('lead',source))).toMatchObject({items:[]})
  expect(await payload(await call('lead',target))).toMatchObject({items:[{id:ticket.id,issueKey:'OPS-1',priority:'high',description:'Details',status:'backlog'}]})
  expect(await payload(await call('router',target+'/issues?search=ops-1&status=backlog'))).toMatchObject({
    items:[{id:ticket.id,issueKey:'OPS-1'}],next:null,
  })
  expect((await call('router','/projects/'+sec.id+'/issues?search=sec-1')).status).toBe(404)
  expect((await call('lead',source+'/items',{...ticket,id:crypto.randomUUID(),expectedTeam:sec.id})).status).toBe(204)
  expect(await payload(await call('lead','/projects/'+sec.id))).toMatchObject({items:[{issueKey:'SEC-1'}]})
  expect(await payload(await call('router','/search',{text:'ops-1'}))).toMatchObject({work:[{id:ticket.id,issueKey:'OPS-1'}]})
  expect(await payload(await call('router','/search',{text:'risk'}))).toMatchObject({work:[{id:ticket.id}]})
  expect(await payload(await call('router','/search',{text:'sec-1'}))).toMatchObject({work:[]})
})

it('pages authorized tickets in stable ID order and excludes other work kinds',async()=>{
  const org=crypto.randomUUID(),path='/'+org+'/projects/'+org
  await request('pager','','POST',{id:org,name:'Pagination'})
  const ids=[crypto.randomUUID(),crypto.randomUUID()].sort()
  for(const [id,kind] of [[ids[1],'ticket'],[crypto.randomUUID(),'epic'],[ids[0],'ticket']])
    expect((await request('pager',path+'/items','POST',{id,kind,title:'Same title'})).status).toBe(204)
  const url=path+'/issues?limit=1'
  expect(await payload(await request('pager',url))).toMatchObject({items:[{id:ids[0]}],next:ids[0]})
  expect(await payload(await request('pager',url+'&after='+ids[0]))).toMatchObject({items:[{id:ids[1]}],next:null})
  expect(await payload(await request('pager',url+'&search=sAmE&status=todo&priority=medium')))
    .toMatchObject({items:[{id:ids[0]}],next:ids[0]})
  for(const filter of ['search=%25','status=done','priority=low'])
    expect(await payload(await request('pager',url+'&'+filter))).toEqual({items:[],next:null})
  expect((await request('pager',url+'&status=invalid')).status).toBe(400)
  expect((await request('pager',url+'&after=invalid')).status).toBe(400)
  expect((await request('outside',url)).status).toBe(404)
})

it('allows only document workspace members to join presence and disallows broadcasts',async()=>{
  const org=crypto.randomUUID(),id=crypto.randomUUID()
  await request('doc-owner','','POST',{id:org,name:'Presence'})
  const {code}=await payload<{code:string}>(await request('doc-owner','/'+org+'/invitations','POST',{email:'doc-editor@example.org'}))
  await request('doc-editor','/redeem','POST',{code,confirm:true})
  await request('doc-owner','/'+org+'/documents','PUT',{id,title:'Live document',body:'Private',revision:0})
  await pg.exec('reset role')
  try{
    await pg.exec("insert into realtime.messages values ('presence')")
    const visible=async(actor:string,topic='taskflow:document:'+id,role='authenticated')=>{
      await pg.query("select set_config('test.jwt',$1,false),set_config('test.topic',$2,false)",[JSON.stringify({sub:actor}),topic])
      await pg.exec(role==='anon'?'set role anon':'set role authenticated')
      try{
        const result=await pg.query('select extension from realtime.messages')
        return result.rows
      }finally{await pg.exec('reset role')}
    }
    expect(await visible('doc-owner')).toEqual([{extension:'presence'}])
    expect(await visible('doc-editor')).toEqual([{extension:'presence'}])
    expect(await visible('doc-stranger')).toEqual([])
    expect(await visible('doc-owner','taskflow:document:'+id,'anon')).toEqual([])
    expect(await visible('doc-owner','taskflow:document:'+crypto.randomUUID())).toEqual([])
    expect(await visible('doc-owner','taskflow:document:invalid')).toEqual([])
    await visible('doc-editor')
    await pg.exec('set role authenticated')
    await expect(pg.exec("insert into realtime.messages values ('presence')")).resolves.toBeDefined()
    await expect(pg.exec("insert into realtime.messages values ('broadcast')")).rejects.toThrow()
    await pg.exec('set role taskflow_runtime')
    const {people}=await payload<{people:{id:string}[]}>(await request('doc-owner','/'+org))
    expect((await request('doc-owner','/'+org+'/members/'+people[0].id,'DELETE')).status).toBe(204)
    await pg.exec('reset role')
    expect(await visible('doc-editor')).toEqual([])
  }finally{await pg.exec('set role taskflow_runtime')}
})

it('sets reactions idempotently and exposes totals without exposing other actors',async()=>{
  const org=crypto.randomUUID(),item=crypto.randomUUID(),comment=crypto.randomUUID()
  const project='/'+org+'/projects/'+org
  const thread=project+'/items/'+item+'/comments'
  const endpoint=thread+'/'+comment+'/reaction'
  await request('author','','POST',{id:org,name:'Reactions'})
  await request('author',project+'/items','POST',{id:item,kind:'ticket',title:'Review note'})
  await request('author',thread,'POST',{id:comment,body:'Ready?',parent:null})
  const call=(user:string,path:string,input?:unknown)=>app.request('/api/v1/organizations'+path,{
    method:input?'PUT':'GET',headers:{'test-user':user,'Content-Type':'application/json'},body:JSON.stringify(input),
  },{ORGANIZATIONS_ENABLED:'true',ISSUE_REACTIONS_ENABLED:'true'})
  const like={reaction:'like',selected:true}
  expect((await request('author',endpoint,'PUT',like)).status).toBe(404)
  expect((await call('',endpoint,like)).status).toBe(401)
  expect((await call('outsider',endpoint,like)).status).toBe(404)
  expect((await call('author',endpoint,{...like,actor:'outsider'})).status).toBe(400)
  expect((await call('author',endpoint,{...like,reaction:'invalid'})).status).toBe(400)
  for(let i=0;i<2;i++)expect((await call('author',endpoint,like)).status).toBe(204)
  expect(await payload(await call('author',thread))).toMatchObject([{reactions:[{reaction:'like',count:1,selected:true}]}])
  const {code}=await payload<{code:string}>(await request('author','/'+org+'/invitations','POST',{email:'reviewer@example.org'}))
  await request('reviewer','/redeem','POST',{code,confirm:true})
  const {people}=await payload<{people:{id:string}[]}>(await request('author','/'+org))
  await request('author',project+'/members','PUT',{member:people[0].id,grant:true})
  expect(await payload(await call('reviewer',thread))).toMatchObject([{reactions:[{reaction:'like',count:1,selected:false}]}])
  expect((await call('reviewer',endpoint,{...like,selected:false})).status).toBe(204)
  expect(await payload(await call('author',thread))).toMatchObject([{reactions:[{reaction:'like',count:1,selected:true}]}])
  expect((await call('author',endpoint,{...like,selected:false})).status).toBe(204)
  expect(await payload(await call('author',thread))).toMatchObject([{reactions:[]}])
})

it('updates a shared layout only for its owner and rejects competing stale writes',async()=>{
  const org=crypto.randomUUID()
  await request('view-owner','','POST',{id:org,name:'Shared editing'})
  const path='/projects/'+org+'/views'
  const initial={name:'Urgent',layout:{version:1,filters:{search:'',kind:'ticket',priority:'high',status:'',assignee:'',sprint:'',epic:'',sort:'Title'},board:true,grouped:false}}
  await workspaceCall(org,'view-owner',path,'POST',initial)
  await workspaceCall(org,'view-owner',path,'POST',{...initial,name:'Existing'})
  const {items}=await payload<{items:{name:string;id:string}[]}>(await workspaceCall(org,'view-owner','/views'))
  const endpoint=path+'/'+items.find(row=>row.name==='Urgent')!.id
  const call=(user:string,body?:unknown)=>app.request('/api/v1/organizations/'+org+endpoint,{
    method:body?'PATCH':'GET',headers:{'test-user':user,'Content-Type':'application/json'},body:JSON.stringify(body),
  },{ORGANIZATIONS_ENABLED:'true',WORKSPACE_TEAMS_ENABLED:'true',SHARED_VIEW_EDITING_ENABLED:'true'})
  expect(await payload(await call('view-owner'))).toMatchObject({name:'Urgent',revision:1})
  expect((await call('outsider',{...initial,revision:1})).status).toBe(404)
  expect((await call('view-owner',{...initial,name:'existing',revision:1})).status).toBe(409)
  expect((await workspaceCall(org,'view-owner',endpoint,'PATCH',{...initial,revision:1})).status).toBe(404)
  const responses=await Promise.all(['First edit','Second edit'].map(name=>call('view-owner',{...initial,name,revision:1})))
  expect(responses.map(response=>response.status).sort()).toEqual([200,409])
  const saved=await payload<{name:string;revision:number}>(responses.find(response=>response.ok)!)
  expect(saved.revision).toBe(2)
  expect(await payload(await call('view-owner'))).toMatchObject(saved)
  expect((await call('view-owner',{...initial,revision:1})).status).toBe(409)
})

it('keeps the original cycle commitment and freezes scope changes on rollover',async()=>{
  const org=crypto.randomUUID(),source=crypto.randomUUID(),target=crypto.randomUUID()
  const original=crypto.randomUUID(),replacement=crypto.randomUUID()
  await request('scope-owner','','POST',{id:org,name:'Cycle scope'})
  const path='/'+org+'/projects/'+org
  const call=(user:string,suffix:string,method='GET',body?:unknown)=>app.request('/api/v1/organizations'+path+suffix,{
    method,headers:{'test-user':user,'Content-Type':'application/json'},body:JSON.stringify(body),
  },{ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',CYCLE_HISTORY_ENABLED:'true',CYCLE_COMMITMENTS_ENABLED:'true',CYCLE_SCOPE_TIMELINE_ENABLED:'true'})
  for(const [id,kind] of [[source,'sprint'],[target,'sprint'],[original,'ticket'],[replacement,'ticket']])
    expect((await call('scope-owner','/items','POST',{id,kind,title:'Cycle issue'})).status).toBe(204)
  const assign=(ticket:string,target:string|null)=>call('scope-owner','/assignment','PUT',{ticket,field:'sprint',target})
  for(let retry=0;retry<2;retry++)expect((await assign(original,source)).status).toBe(204)
  const start=(revision:number)=>call('scope-owner','/items/'+source,'PATCH',{status:'in_progress',revision})
  expect((await start(1)).status).toBe(204)
  expect((await start(1)).status).toBe(409)
  expect((await assign(original,null)).status).toBe(204)
  expect((await assign(replacement,source)).status).toBe(204)
  const scope={committed:1,committedPoints:0,added:1,removed:1}
  expect(await payload(await call('scope-owner','/planning'))).toMatchObject({cycleScopes:{[source]:scope}})
  expect((await call('outsider','/planning')).status).toBe(404)
  expect((await call('scope-owner','/rollover','PUT',{source,target,tickets:[replacement],closeRevision:2})).status).toBe(204)
  const plan=await payload<{cycleTimeline:unknown[]}>(await call('scope-owner','/planning'))
  expect(plan).toMatchObject({cycleScopes:{},cycleHistory:[{source,scope}]})
  expect(plan.cycleTimeline).toHaveLength(4)
  expect(plan.cycleTimeline).toEqual(expect.arrayContaining([
    expect.objectContaining({ticket:replacement,fromCycle:source,toCycle:target,rollover:true}),
    expect.objectContaining({ticket:replacement,fromCycle:null,toCycle:source,rollover:false}),
    expect.objectContaining({ticket:original,fromCycle:source,toCycle:null,rollover:false}),
    expect.objectContaining({ticket:original,fromCycle:null,toCycle:source,rollover:false}),
  ]))
})

it('processes only owner-authorized GitHub events and reopens only an unchanged automatic close',async()=>{
  const owner='github-owner',org=crypto.randomUUID(),repository='octo/project'
  const connect=()=>({db:db as unknown as TaskDatabase,close:async()=>{}})
  const env={
    ORGANIZATIONS_ENABLED:'true',ISSUE_WORKFLOW_ENABLED:'true',GITHUB_WEBHOOK_INTAKE_ENABLED:'true',
    GITHUB_AUTOMATIC_SYNC_ENABLED:'true',CLERK_AUTHORIZED_PARTIES:'http://localhost',
    GITHUB_APP_ID:'42',GITHUB_APP_SLUG:'example',GITHUB_CLIENT_ID:'example',GITHUB_CLIENT_SECRET:'fixture',
    GITHUB_TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('hex'),GITHUB_WEBHOOK_SECRET:randomBytes(32).toString('hex'),
    GITHUB_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs1',format:'pem'}).toString(),
  }
  const project='/'+org+'/projects/'+org
  const gateway='http://localhost/api/v1'
  const github=project+'/github'
  const cookie='tf_github_account='+seal(githubConfig(env),{
    user:owner,org,project:org,login:'octo',token:'user-fixture',repo:repository,
    repositoryId:34,installationId:12,expires:Date.now()+60_000,
  })
  let providerState='open'
  let installationResponse=200
  let repositoryInstallationResponse=200
  let duringRepositoryCheck:(()=>Promise<void>)|undefined
  let suspendedAt:string|null=null
  const provider=vi.fn(async(input:string,init?:RequestInit)=>{
    const url=new URL(input)
    if(url.pathname==='/app')return Response.json({id:42,slug:'example'})
    if(url.pathname==='/app/installations/12'){
      return Response.json({id:12,app_id:42,suspended_at:suspendedAt},{status:installationResponse})
    }
    if(url.pathname==='/app/installations/12/access_tokens'){
      expect(JSON.parse(String(init?.body))).toEqual({repository_ids:[34],permissions:{issues:'read'}})
      return Response.json({token:'install-fixture'})
    }
    if(url.pathname==='/repos/'+repository+'/installation'){
      await duringRepositoryCheck?.()
      return Response.json({id:12,app_id:42},{status:repositoryInstallationResponse})
    }
    if(url.pathname==='/repos/'+repository)return Response.json({id:34,full_name:repository,permissions:{admin:true}})
    if(url.pathname==='/repos/'+repository+'/issues/56')return Response.json({number:56,title:'Fix own ticket',state:providerState})
    return new Response(null,{status:404})
  })
  vi.stubGlobal('fetch',provider)
  const call=(actor:string,path:string,method='GET',body?:unknown)=>app.request(gateway+'/organizations'+path,{
    method,body:JSON.stringify(body),headers:{'test-user':actor,cookie,'Content-Type':'application/json'},
  },env)
  const deliver=(action:'closed'|'reopened',repositoryId=34)=>{
    const body=JSON.stringify({action,installation:{id:12},repository:{id:repositoryId},issue:{number:56,updated_at:crypto.randomUUID()}})
    return app.request(gateway+'/webhooks/github',{method:'POST',body,headers:{
      'X-GitHub-Event':'issues','X-GitHub-Delivery':crypto.randomUUID(),
      'X-Hub-Signature-256':'sha256='+createHmac('sha256',env.GITHUB_WEBHOOK_SECRET).update(body).digest('hex'),
    }},env)
  }
  const lifecycle=(action:'suspend'|'deleted'|'unsuspend',options=env,signed=true)=>{
    const body=JSON.stringify({action,installation:{id:12}})
    return app.request(gateway+'/webhooks/github',{method:'POST',body,headers:{
      'X-GitHub-Event':'installation','X-GitHub-Delivery':crypto.randomUUID(),
      'X-Hub-Signature-256':signed?'sha256='+createHmac('sha256',env.GITHUB_WEBHOOK_SECRET).update(body).digest('hex'):'',
    }},options)
  }
  const removeRepository=(id:number,installationId=12)=>{
    const body=JSON.stringify({action:'removed',installation:{id:installationId},repositories_removed:[{id}]})
    return app.request(gateway+'/webhooks/github',{method:'POST',body,headers:{
      'X-GitHub-Event':'installation_repositories','X-GitHub-Delivery':crypto.randomUUID(),
      'X-Hub-Signature-256':'sha256='+createHmac('sha256',env.GITHUB_WEBHOOK_SECRET).update(body).digest('hex'),
    }},env)
  }
  try{
    expect((await call(owner,'','POST',{id:org,name:'GitHub studio'})).ok).toBe(true)
    expect((await call('outside',github+'/automatic','PUT',{confirm:true})).status).toBe(404)
    expect(provider).not.toHaveBeenCalled()
    const ticket=await payload<string>(await call(owner,github+'/issues/import','POST',{
      number:56,title:'Fix own ticket',repository,shareWithProject:true,
    }))
    expect((await deliver('closed')).status).toBe(204)
    expect((await call(owner,github+'/automatic','PUT',{confirm:true})).status).toBe(204)
    const directory=await payload<{code:string}>(await request(owner,'/'+org+'/invitations','POST',{email:'github-member@example.org'}))
    expect((await request('github-member','/redeem','POST',{code:directory.code,confirm:true})).ok).toBe(true)
    const {people}=await payload<{people:{id:string}[]}>(await request(owner,'/'+org))
    expect((await call(owner,project+'/members','PUT',{member:people[0].id,grant:true})).status).toBe(204)
    expect((await call('github-member',github+'/automatic/activity')).status).toBe(403)
    const activity=async()=>payload<{issue:number;action:string;state:string;receivedAt:string}[]>(await call(owner,github+'/automatic/activity'))
    const read=async()=>{
      const data=await payload<{items:{id:string;status:string;revision:number}[]}>(await call(owner,project))
      return data.items.find(item=>item.id===ticket)!
    }
    providerState='closed'
    await dispatchGithubIssues(env,connect)
    expect((await read()).status).toBe('todo')
    expect((await deliver('closed',35)).status).toBe(204)
    await dispatchGithubIssues(env,connect)
    expect((await read()).status).toBe('todo')
    expect((await deliver('closed')).status).toBe(204)
    expect(await activity()).toEqual([expect.objectContaining({issue:56,action:'closed',state:'queued'})])
    await dispatchGithubIssues(env,connect)
    expect((await read()).status).toBe('done')
    expect(await activity()).toEqual([expect.objectContaining({issue:56,action:'closed',state:'applied'})])
    providerState='open'
    expect((await deliver('reopened')).status).toBe(204)
    await dispatchGithubIssues(env,connect)
    expect((await read()).status).toBe('todo')

    const {revision}=await read()
    expect((await call(owner,project+'/items/'+ticket,'PATCH',{revision,status:'done'})).status).toBe(204)
    expect((await deliver('reopened')).status).toBe(204)
    await dispatchGithubIssues(env,connect)
    expect((await read()).status).toBe('done')

    const binding=async()=>payload<{binding:{id:string}|null}>(await call(owner,github+'/automatic'))
    expect((await binding()).binding).toBeTruthy()
    const beforeRemoval=provider.mock.calls.length
    expect((await removeRepository(35)).status).toBe(204)
    expect((await removeRepository(34,13)).status).toBe(204)
    expect(provider).toHaveBeenCalledTimes(beforeRemoval)
    expect((await removeRepository(34)).status).toBe(204)
    expect((await binding()).binding).toBeTruthy()
    repositoryInstallationResponse=503
    expect((await removeRepository(34)).status).toBe(503)
    const originalBinding=(await binding()).binding
    repositoryInstallationResponse=404
    duringRepositoryCheck=async()=>{
      expect((await call(owner,github+'/automatic','PUT',{confirm:true})).status).toBe(204)
    }
    expect((await removeRepository(34)).status).toBe(204)
    expect((await binding()).binding?.id).not.toBe(originalBinding?.id)
    expect((await binding()).binding).toBeTruthy()
    duringRepositoryCheck=undefined
    expect((await removeRepository(34)).status).toBe(204)
    expect((await binding()).binding).toBeNull()
    expect((await removeRepository(34)).status).toBe(204)
    expect((await call(owner,github+'/automatic','PUT',{confirm:true})).status).toBe(204)
    const beforeLifecycle=provider.mock.calls.length
    expect((await lifecycle('suspend',env,false)).status).toBe(403)
    expect((await lifecycle('suspend',{...env,GITHUB_AUTOMATIC_SYNC_ENABLED:'false'})).status).toBe(204)
    expect(provider).toHaveBeenCalledTimes(beforeLifecycle)
    expect((await lifecycle('suspend')).status).toBe(204)
    installationResponse=503
    expect((await lifecycle('deleted')).status).toBe(503)
    expect((await binding()).binding).toBeTruthy()
    installationResponse=200
    suspendedAt=new Date().toISOString()
    expect((await lifecycle('suspend')).status).toBe(204)
    expect((await binding()).binding).toBeNull()
    expect((await lifecycle('unsuspend')).status).toBe(204)
    expect((await binding()).binding).toBeNull()
    suspendedAt=null
    expect((await call(owner,github+'/automatic','PUT',{confirm:true})).status).toBe(204)
    installationResponse=404
    expect((await lifecycle('deleted')).status).toBe(204)
    expect((await binding()).binding).toBeNull()
    const before=provider.mock.calls.length
    expect(await activity()).toEqual([])
    expect((await deliver('reopened')).status).toBe(204)
    await dispatchGithubIssues(env,connect)
    expect(provider).toHaveBeenCalledTimes(before)
  }finally{vi.unstubAllGlobals()}
},15000)
