import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { createApp } from './app'
import type { TaskDatabase } from './db/client'
import type { Discussion, DiscussionAction } from '../shared/schemas/discussion'
import { unauthenticated } from './lib/api-error'

const owner = 'user_Owner'
const member = 'user_Reader'
const outsider = 'user_Other'
const pg = new PGlite()
const db = drizzle(pg)
// Both drivers support the PostgreSQL transaction and query operations used here.
const app = createApp({
  connect: () => ({ db: db as unknown as TaskDatabase, close: async () => {} }),
  authenticate: async (c, next) => {
    const id = c.req.header('test-actor')
    if (!id) throw unauthenticated()
    c.set('userId', id)
    await next()
  },
})
function request(actor: string, path: string, input?: unknown, enabled = true, method = input ? 'POST' : 'GET') {
  return app.request('/api/v1/tasks' + path, {
    method, headers: { 'test-actor': actor, 'Content-Type': 'application/json' },
    body: input === undefined ? undefined : JSON.stringify(input),
  }, { COLLABORATION_ENABLED: String(enabled) })
}
async function ticket() {
  const result = await request(owner, '', { title: 'Release checklist' })
  expect(result.status).toBe(201)
  return (await result.json() as { data: { id: string } }).data.id
}
function change(actor: string, id: string, action: DiscussionAction) {
  return request(actor, '/' + id + '/discussion', action)
}
async function details(actor: string, id: string): Promise<Discussion> {
  const result = await request(actor, '/' + id + '/discussion')
  expect(result.status).toBe(200)
  return (await result.json() as { data: Discussion }).data
}
const migration = (file: string) => readFile(new URL('../' + file, import.meta.url), 'utf8')
beforeAll(async () => {
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE taskflow_runtime;')
  await pg.exec(await migration('drizzle/0000_sturdy_scarlet_spider.sql'))
  await pg.exec(`GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO taskflow_runtime;
    CREATE POLICY tasks_clerk_owner ON public.tasks FOR ALL TO taskflow_runtime
      USING (user_id = nullif(current_setting('taskflow.clerk_user_id', true),''))
      WITH CHECK (user_id = nullif(current_setting('taskflow.clerk_user_id', true),''));`)
  for (const file of ['0001_user_profiles', '0002_subtasks', '0003_ticket_collaboration']) {
    await pg.exec(await migration('drizzle/' + file + '.sql'))
  }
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
  await pg.exec(await migration('scripts/sql/taskflow-discussion-realtime.sql'))
  await pg.exec('SET ROLE taskflow_runtime')
}, 30_000)
afterAll(() => pg.close())

describe('ticket discussions with PostgreSQL RLS and simulated Clerk identities', () => {
  it('requires authentication and the release flag, rejects forged authors, and conceals private tickets', async () => {
    const id = await ticket()
    const path = '/' + id + '/discussion'
    expect((await request('', path)).status).toBe(401)
    expect((await request(owner, path, undefined, false)).status).toBe(404)
    expect((await request(outsider, path)).status).toBe(404)
    expect((await request(owner, path, { type: 'post', id: crypto.randomUUID(), body: 'hi', parentId: null, authorId: outsider })).status).toBe(400)
  })
  it('atomically promotes the selected snapshot and preserves ticket and discussion through retries', async () => {
    const id = await ticket()
    const commentId = crypto.randomUUID()
    await change(owner, id, { type: 'post', id: commentId, parentId: null, body: 'Ready for kickoff' })
    await request(owner, '/' + id + '/subtasks', { title: 'Review scope' })
    const [row] = (await details(owner, id)).subtasks
    const action = { type: 'project', name: 'Release', promotions: [row] } as const
    expect((await change(owner, id, { ...action, promotions: [{ ...row, title: 'Stale title' }] })).status).toBe(409)
    expect((await details(owner, id)).project).toBeNull()
    for (let n = 0; n < 2; n++) expect((await change(owner, id, { ...action, promotions: [row] })).status).toBe(204)
    const saved = await details(owner, id)
    expect(saved.project?.tickets).toHaveLength(2)
    expect(saved.comments[0].id).toBe(commentId)
    expect(await (await request(owner, '/' + id + '/subtasks')).json()).toEqual({ data: [] })
  })
  it('allows member replies, restricts moderation and task edits, and checks removal immediately', async () => {
    const id = await ticket()
    const rootId = crypto.randomUUID()
    const root = { type: 'post', id: rootId, parentId: null, body: 'Review scope' } as const
    await change(owner, id, { type: 'project', name: 'New project', promotions: [] })
    await change(owner, id, { type: 'membership', memberId: member, grant: true })
    for (let n = 0; n < 2; n++) expect((await change(owner, id, root)).status).toBe(204)
    const reply = { ...root, id: crypto.randomUUID(), parentId: rootId }
    expect((await change(member, id, reply)).status).toBe(204)
    expect((await change(member, id, { ...reply, id: crypto.randomUUID(), parentId: reply.id })).status).toBe(409)
    expect((await change(member, id, { type: 'resolve', id: rootId, resolved: true })).status).toBe(403)
    expect((await request(member, '/' + id, { title: 'Other title' }, true, 'PATCH')).status).toBe(404)
    expect((await details(member, id)).comments.map(row => row.authorId)).toEqual([owner, member])
    await change(owner, id, { type: 'resolve', id: rootId, resolved: true })
    expect((await change(member, id, { ...reply, id: crypto.randomUUID() })).status).toBe(409)
    await change(owner, id, { type: 'resolve', id: rootId, resolved: false })
    for (let n = 0; n < 2; n++) expect((await change(owner, id, { type: 'follow-up', id: rootId, title: 'Review scope' })).status).toBe(204)
    expect((await details(member, id)).project?.tickets).toHaveLength(2)
    await change(owner, id, { type: 'membership', memberId: member, grant: false })
    expect((await request(member, '/' + id + '/discussion')).status).toBe(404)
    expect((await change(member, id, { ...reply, id: crypto.randomUUID() })).status).toBe(404)
    expect((await request(outsider, '/' + id + '/discussion')).status).toBe(404)
  })
  it('authorizes the private topic using the JWT subject and emits a content-free notification', async () => {
    const id = await ticket()
    await change(owner, id, { type: 'project', name: 'Private release', promotions: [] })
    await change(owner, id, { type: 'membership', memberId: member, grant: true })
    await change(owner, id, { type: 'post', parentId: null, id: crypto.randomUUID(), body: 'Private notes' })
    await pg.exec('RESET ROLE')
    try {
      const topic = 'taskflow:ticket:' + id
      expect((await pg.query('SELECT DISTINCT * FROM realtime.notifications WHERE topic = $1', [topic])).rows)
        .toEqual([{ payload: {}, event: 'changed', topic, private: true }])
      await pg.exec('SET ROLE authenticated')
      await pg.query("SELECT set_config('test.topic',$1,false)", [topic])
      for (const actor of [owner, member, outsider]) {
        await pg.query("SELECT set_config('test.jwt',$1,false)", [JSON.stringify({ sub: actor })])
        expect((await pg.query('SELECT taskflow_discussion_private.can_receive($1) AS allowed', [topic])).rows)
          .toEqual([{ allowed: actor !== outsider }])
        expect((await pg.query('SELECT * FROM realtime.messages')).rows).toHaveLength(actor === outsider ? 0 : 1)
        await expect(pg.query("INSERT INTO realtime.messages VALUES ('broadcast')")).rejects.toMatchObject({ code: '42501' })
      }
      await pg.exec('RESET ROLE; SET ROLE anon')
      expect((await pg.query('SELECT * FROM realtime.messages')).rows).toHaveLength(0)
      await pg.query("SELECT set_config('test.topic','unrelated',false)")
      expect((await pg.query('SELECT * FROM realtime.messages')).rows).toHaveLength(1)
    } finally { await pg.exec('RESET ROLE; SET ROLE taskflow_runtime') }
  })
})
