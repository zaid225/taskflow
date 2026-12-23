import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { preview } from 'vite'

// These requests must finish before opening a database connection.
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE = `postgres://smoke:${randomUUID()}@127.0.0.1:1/taskflow_smoke`
const host = '127.0.0.1'
const server = await preview({ preview: { host, port: 4187, strictPort: true } })
const origin = `http://${host}:4187`

try {
  const health = await fetch(origin + '/api/v1/health')
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), { data: { status: 'ok' } })
  assert.equal(health.headers.get('cache-control'), 'no-store')

  const id = '10000000-0000-4000-8000-000000000001'
  for (const [method, path] of [
    ['POST', '/organizations/' + id + '/projects/' + id + '/mcp'],
    ['POST', '/organizations/' + id + '/projects/' + id + '/github/start'],
    ['GET', '/tasks'], ['GET', '/tasks/stats'], ['GET', '/tasks/' + id],
    ['POST', '/tasks'], ['PATCH', '/tasks/reorder'],
    ['PATCH', '/tasks/' + id], ['DELETE', '/tasks/' + id],
    ['GET', '/tasks/' + id + '/subtasks'], ['POST', '/tasks/' + id + '/subtasks'],
    ['PATCH', '/tasks/' + id + '/subtasks/' + id], ['DELETE', '/tasks/' + id + '/subtasks/' + id],
    ['GET', '/tasks/' + id + '/discussion'], ['POST', '/tasks/' + id + '/discussion'],
    ['GET', '/organizations/' + id + '/spaces'], ['GET', '/organizations/' + id + '/spaces/' + id + '/preview'],
    ['PUT', '/organizations/' + id + '/spaces/' + id + '/rules'],
    ['GET', '/organizations/' + id + '/settings'], ['PUT', '/organizations/' + id + '/logo'],
    ['GET', '/organizations/' + id + '/projects/' + id + '/logo'],
    ['DELETE', '/organizations/' + id + '/projects/' + id + '/logo'],
    ['PATCH', '/organizations/' + id + '/projects/' + id + '/items/' + id],
    ['PATCH', '/organizations/' + id + '/projects/' + id + '/items/' + id + '/dates'],
    ['GET', '/organizations/' + id + '/projects/' + id + '/items/' + id + '/comments'],
    ['POST', '/organizations/' + id + '/projects/' + id + '/items/' + id + '/comments'],
    ['GET', '/organizations/' + id + '/documents'], ['PUT', '/organizations/' + id + '/documents'],
    ['GET', '/organizations/' + id + '/documents/' + id], ['POST','/organizations/' + id + '/inbox/read'],
    ['GET', '/organizations/' + id + '/rules'], ['PUT', '/organizations/' + id + '/rules'],
    ['GET', '/organizations/' + id + '/notifications'], ['POST', '/organizations/' + id + '/notifications/read'],
    ['PUT', '/organizations/' + id + '/notifications/settings'], ['GET', '/organizations/' + id + '/notifications/settings'],
    ['POST', '/organizations/' + id + '/notifications/push/enable'], ['POST', '/organizations/' + id + '/notifications/push/disable'],
    ['POST', '/organizations/' + id + '/notifications/push/check'],
    ['POST', '/organizations/' + id + '/notifications/push/test'],
    ['POST', '/organizations/' + id + '/notifications/push/disable-all'],
    ['GET', '/organizations/' + id + '/initiatives'], ['GET', '/organizations/' + id + '/inbox'], ['GET', '/organizations/' + id + '/overview'], ['GET', '/organizations/' + id + '/billing'],
    ['GET', '/organizations/' + id + '/billing/invoices'], ['POST', '/organizations/' + id + '/search'],
    ['POST', '/organizations/' + id + '/billing/subscribe'], ['POST', '/organizations/' + id + '/billing/cancel'],
    ['GET', '/organizations'], ['POST', '/organizations/redeem'],
    ['GET', '/workflows/ai/status'], ['POST', '/workflows/ai/plan'],
    ['POST', '/profile'], ['PUT', '/profile'],
  ]) {
    const response = await fetch(origin + '/api/v1' + path, { method, redirect: 'manual' })
    assert.equal(response.status, 401, method + ' ' + path)
    assert.equal(response.headers.get('www-authenticate'), 'Bearer')
    assert.equal((await response.json()).error.code, 'UNAUTHENTICATED')
  }

  for (const path of ['/api', '/api/v1/unknown']) {
    const response = await fetch(origin + path)
    assert.equal(response.status, 404)
    assert.equal((await response.json()).error.code, 'NOT_FOUND')
  }

  const pushWorker = await fetch(origin + '/taskflow-push.js')
  assert.equal(pushWorker.status, 200)
  assert.match(pushWorker.headers.get('content-type') ?? '', /javascript/)
  assert.match(await pushWorker.text(), /notificationclick/)

  for (const path of ['/', '/organizations?inbox=1', '/dashboard', '/tasks', '/tasks/' + id, '/discussion/' + id, '/board', '/calendar', '/execution', '/timeline', '/focus', '/workflows', '/workflows?studio=ai', '/profile', '/sign-in', '/sign-up', '/forgot-password', '/reset-password', '/sso-callback']) {
    const response = await fetch(origin + path, { headers: { Accept: 'text/html' } })
    assert.equal(response.status, 200, path)
    assert.match(response.headers.get('content-type') ?? '', /text\/html/)
    assert.match(await response.text(), /<div id="root">/)
  }

  console.log('Workerd preview passed: health, protected task and profile operations, API 404s, and SPA deep links.')
} finally {
  await server.close()
}
