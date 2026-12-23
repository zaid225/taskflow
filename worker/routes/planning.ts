import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { makePlanningContext, normalizeModelPlan, planningRequestSchema } from '../../shared/workflows/ai-planning'
import type { WorkerBindings } from '../db/client'
import { RequestError, invalidInput } from '../lib/api-error'
import type { ApiEnv } from '../middleware/clerk-session'
import { PlanningProviderError, type PlanningProvider } from '../services/planning-provider'

function enabled(env: WorkerBindings, url: URL) {
  return env.APP_ENV === 'development' && (env.AI_PLANNING_ENABLED === 'true' || !!env.LOCAL_GEMINI_MODEL) && !env.HYPERDRIVE
    && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
}

function configured(env: WorkerBindings) {
  const apiKey = env.OPENROUTER_API_KEY?.trim()
  const model = env.LOCAL_GEMINI_MODEL || env.OPENROUTER_PLANNING_MODEL?.trim()
  const maxTokens=Number(env.AI_MAX_OUTPUT_TOKENS??4000)
  const limit=Number(env.AI_REQUESTS_PER_MINUTE??5)
  if(!Number.isInteger(maxTokens)||maxTokens<512||maxTokens>4000||!Number.isInteger(limit)||limit<1||limit>5)return
  return apiKey && model && model.length <= 100 && /^[\w.-]+\/[\w.-]+(?::[\w.-]+)?$/.test(model) ? { apiKey, model, maxTokens, limit } : undefined
}

async function invoke<T>(request: AbortSignal, timeoutMs: number, run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop: (() => void) | undefined
  try {
    const limit = new Promise<never>((_resolve, reject) => {
      stop = () => {
        reject(new RequestError(408, 'AI_CANCELLED', 'The planning request was cancelled.'))
        controller.abort()
      }
      timer = setTimeout(() => {
        reject(new RequestError(504, 'AI_TIMEOUT', 'The planning provider timed out. Try a smaller brief.'))
        controller.abort()
      }, timeoutMs)
      request.addEventListener('abort', stop, { once: true })
      if (request.aborted) stop()
    })
    return await Promise.race([limit, Promise.resolve().then(() => {
      controller.signal.throwIfAborted()
      return run(controller.signal)
    })])
  } finally {
    clearTimeout(timer)
    if (stop) request.removeEventListener('abort', stop)
  }
}

export function createPlanningRoutes(provider: PlanningProvider, timeoutMs = 25_000) {
  const quota = new Map<string, number>()
  const active = new Set<string>()
  let started = Date.now()
  let calls = 0
  const routes = new Hono<ApiEnv>()

  return routes
    .get('/status', c => {
      const config=enabled(c.env,new URL(c.req.url))?configured(c.env):undefined
      return c.json({data:config?{available:true,model:config.model}:{available:false}})
    })
    .post('/plan', bodyLimit({
      maxSize: 96 * 1024,
      onError: () => { throw new RequestError(413, 'AI_INPUT_TOO_LARGE', 'The planning request is too large.') },
    }), async c => {
      const url = new URL(c.req.url)
      if (!enabled(c.env, url)) throw new RequestError(404, 'AI_DISABLED', 'AI planning is disabled in this environment.')
      const config = configured(c.env)
      if (!config) throw new RequestError(503, 'AI_NOT_CONFIGURED', 'AI provider not configured.')
      const origin = c.req.header('Origin')
      if (origin && origin !== url.origin || c.req.header('Sec-Fetch-Site') === 'cross-site') {
        throw new RequestError(403, 'AI_ORIGIN', 'Open the local TaskFlow workspace to request a plan.')
      }
      if (c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        throw new RequestError(415, 'AI_MEDIA', 'Send a JSON planning brief.')
      }
      const parsed = planningRequestSchema.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) throw invalidInput(parsed.error)
      const userId = c.get('userId')
      if (!userId) throw new RequestError(401, 'UNAUTHENTICATED', 'Sign in to request a plan.')
      if (Date.now() - started >= 60_000) {
        started = Date.now()
        quota.clear()
        calls = 0
      }
      const current = quota.get(userId) ?? 0
      if (current >= config.limit || calls >= 20 || active.has(userId) || active.size >= 2) {
        c.header('Retry-After', String(Math.max(1, Math.ceil((60_000 - (Date.now() - started)) / 1000))))
        throw new RequestError(429, 'AI_RATE_LIMIT', 'The local planning limit was reached. Try again shortly.')
      }
      quota.set(userId, current + 1)
      calls++
      active.add(userId)
      const input = parsed.data
      const context = input.canvas ? makePlanningContext(input.canvas, input.selected) : null
      let raw: unknown
      try {
        raw = await invoke(c.req.raw.signal, timeoutMs, signal => provider({ ...input, canvas: context }, config, signal))
      } catch (error) {
        if (error instanceof RequestError) throw error
        if (error instanceof PlanningProviderError && error.reason === 'refused') {
          throw new RequestError(422, 'AI_REFUSED', 'The provider declined this request. Revise the brief and try again.')
        }
        if (error instanceof PlanningProviderError && error.reason === 'invalid') {
          throw new RequestError(502, 'AI_INVALID', 'The provider returned an incomplete or invalid proposal. Your canvas has not changed.')
        }
        if (error instanceof PlanningProviderError && error.reason === 'configuration') {
          throw new RequestError(503, 'AI_CONFIGURATION', 'Check OpenRouter credentials, credits and model support for strict structured output.')
        }
        if (error instanceof PlanningProviderError && error.reason === 'limited') {
          throw new RequestError(429, 'AI_RATE_LIMIT', 'OpenRouter is rate limiting requests. Try again later.')
        }
        throw new RequestError(502, 'AI_PROVIDER_ERROR', 'The planning provider could not complete the request.')
      } finally {
        active.delete(userId)
      }
      try {
        return c.json({ data: normalizeModelPlan(raw, { ...input, canvas: context }, config.model) })
      } catch {
        throw new RequestError(502, 'AI_INVALID', 'The provider returned an invalid workflow proposal. Your canvas has not changed.')
      }
    })
}
