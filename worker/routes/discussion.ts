import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { discussionAction } from '../../shared/schemas/discussion'
import { taskIdSchema } from '../../shared/schemas/tasks'
import { withClerkTransaction } from '../db/authenticated-transaction'
import type { openDatabase } from '../db/client'
import { RequestError, unauthenticated } from '../lib/api-error'
import { parse, readJson } from '../lib/request'
import type { ApiEnv } from '../middleware/clerk-session'
import { discussionRepository } from '../repositories/discussion-repository'
import { discussionService } from '../services/discussion-service'

export function createDiscussionRoutes(connect: typeof openDatabase) {
  const path = '/:id/discussion'
  async function run<T>(c: Context<ApiEnv>, action: (service: ReturnType<typeof discussionService>) => Promise<T>) {
    const actor = c.get('userId')
    if (!actor) throw unauthenticated()
    if (c.env.COLLABORATION_ENABLED !== 'true') throw new RequestError(404, 'NOT_FOUND', 'Discussion is unavailable.')
    const id = parse(taskIdSchema, c.req.param('id'))
    const { db, close } = connect(c.env)
    try {
      return await withClerkTransaction(db, actor, tx => action(discussionService(discussionRepository(tx, actor, id), actor, id)))
    } finally { await close() }
  }
  const routes = new Hono<ApiEnv>()
  routes.use(path, bodyLimit({ maxSize: 32 * 1024, onError: () => { throw new RequestError(413, 'BODY_TOO_LARGE', 'Request is too large.') } }))
  routes.get(path, async c => c.json({ data: await run(c, s => s.read()) }))
  routes.post(path, async c => {
    const input = parse(discussionAction, await readJson(c))
    await run(c, s => s.change(input))
    return c.body(null, 204)
  })
  return routes
}
