import type { ClerkHonoVariables } from '@clerk/hono'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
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
  return app.request('/api/v1/organizations' + path, { method, headers: { 'test-user': actor, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { ORGANIZATIONS_ENABLED: String(enabled) })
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
    expect((await request('editor',selected+'/items','POST',{id,kind,title:'Release work'})).status).toBe(204)
    expect((await request('manager',path+'/'+org+'/items/'+id,'PATCH',{status:'done'})).status).toBe(404)
    expect((await request('editor',selected+'/items/'+id,'PATCH',{status:'done'})).status).toBe(204)
  }
  const view=await payload<{items:{status:string}[]}>(await request('editor',selected))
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
