import { bodyLimit } from 'hono/body-limit'
import { recordCheck } from './repositories/billing-repository'
import { reconcile } from './services/billing-events'
import { githubRoutes } from './routes/github'
import { receiveGithubDelivery } from './services/github-deliveries'
import { organizationRoutes } from './routes/organizations'
import { createDiscussionRoutes } from './routes/discussion'
import { Hono, type MiddlewareHandler } from 'hono'
import { withClerkTransaction } from './db/authenticated-transaction'
import { openDatabase } from './db/client'
import { RequestError } from './lib/api-error'
import { requireClerkSession, type ApiEnv } from './middleware/clerk-session'
import { createSubtaskRepository } from './repositories/subtask-repository'
import { createSubtaskService } from './services/subtask-service'
import { createTaskRepository } from './repositories/task-repository'
import { createPlanningRoutes } from './routes/planning'
import { openRouterPlanningProvider } from './services/planning-provider'
import { createProfileRoutes } from './routes/profile'
import { createTaskRoutes, type WithTasks, type WithSubtasks } from './routes/tasks'
import { createTaskService } from './services/task-service'

export function createApp({
  authenticate = requireClerkSession,
  connect = openDatabase,
  planningProvider = openRouterPlanningProvider,
  planningTimeoutMs,
}: {
  authenticate?: MiddlewareHandler<ApiEnv>
  connect?: typeof openDatabase
  planningProvider?: typeof openRouterPlanningProvider
  planningTimeoutMs?: number
} = {}) {
  const withTasks: WithTasks = async (env, userId, action) => {
    const { db, close } = connect(env)
    try {
      return await withClerkTransaction(db, userId, (tx) => action(createTaskService(createTaskRepository(tx, userId))))
    } finally {
      await close()
    }
  }

  const withSubtasks: WithSubtasks = async (env, userId, taskId, action) => {
    const { db, close } = connect(env)
    try {
      return await withClerkTransaction(db, userId, async tx =>
        action(await createSubtaskService(createSubtaskRepository(tx, userId, taskId))))
    } catch (error) {
      const cause = error instanceof Error && error.cause ? error.cause : error
      if (typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === '42P01') {
        throw new RequestError(503, 'SUBTASKS_UNAVAILABLE', 'Subtasks are not available yet.')
      }
      throw error
    } finally {
      await close()
    }
  }

  const app = new Hono<ApiEnv>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    await next()
  })
  app.onError((error, c) => {
    if (error instanceof RequestError) {
      if (error.status === 401) c.header('WWW-Authenticate', 'Bearer')
      return c.json(error.toJSON(), error.status)
    }
    // Do not log raw database/SDK errors or request details.
    console.error('TaskFlow API request failed unexpectedly.')
    return c.json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } }, 500)
  })
  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } }, 404))

  app.post('/api/v1/webhooks/razorpay',bodyLimit({maxSize:256*1024}),async c=>{
    await reconcile(c.env,new Uint8Array(await c.req.arrayBuffer()),c.req.header('x-razorpay-signature')??'',
      async(mode,digest,sub)=>{
        const {db,close}=connect(c.env)
        try {await recordCheck(db,mode,digest,sub)} finally {await close()}
      })
    return c.body(null,204)
  })
  app.post('/api/v1/webhooks/github',bodyLimit({maxSize:2*1024*1024}),async c=>{
    await receiveGithubDelivery(c.env,connect,new Uint8Array(await c.req.arrayBuffer()),
      c.req.header('x-hub-signature-256'),c.req.header('x-github-event'),c.req.header('x-github-delivery'))
    return c.body(null,204)
  })
  app.route('/api/v1',githubRoutes)
  app.get('/api/v1/health', (c) => c.json({ data: { status: 'ok' } }))
  app.use('/api/v1/workflows/ai/*', authenticate)
  app.route('/api/v1/workflows/ai', createPlanningRoutes(planningProvider, planningTimeoutMs))
  app.use('/api/v1/tasks/*', authenticate)
  app.use('/api/v1/profile', authenticate)
  app.use('/api/v1/organizations/*', authenticate)
  app.route('/api/v1/organizations', organizationRoutes(connect))
  app.route('/api/v1/profile', createProfileRoutes(connect))
  app.route('/api/v1/tasks', createDiscussionRoutes(connect))
  return app.route('/api/v1/tasks', createTaskRoutes(withTasks, withSubtasks))
}
