import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app'
import type { WorkerBindings } from '../db/client'
import { openRouterPlanningProvider, PlanningProviderError } from '../services/planning-provider'
import { normalizeModelPlan, type PlanningRequest } from '../../shared/workflows/ai-planning'

const baseUrl = 'http://localhost/api/v1/workflows/ai'
const configured: WorkerBindings = {
  APP_ENV: 'development', AI_PLANNING_ENABLED: 'true', OPENROUTER_API_KEY: 'fixture-only', OPENROUTER_PLANNING_MODEL: 'fixture/planner',
}
const request: PlanningRequest = {
  consent: true, action: 'generate', selected: [], canvas: null,
  brief: { description: 'Build authentication.', stack: '', constraints: '', objective: '', deadline: '', depth: 'standard', maxTasks: 4 },
}
const node = (ref: string, kind = 'task') => ({
  ref, kind, title: 'Plan step ' + ref, description: 'Verified flow', priority: 'medium', dueDate: '', acceptance: 'Tests pass', estimate: '', notes: '',
})
const edge = (source: string, target: string) => ({ source, target, label: '' })
function modelReply() {
  return {
    title: 'Authentication plan', summary: 'Plan the new login workflow.',
    goals: ['Secure signin'], assumptions: [], questions: [], risks: [], explanations: ['Start before implementing.'],
    nodes: [node('n1', 'start'), node('n2')],
    edges: [edge('n1', 'n2')],
  }
}
const post = (body: unknown = request): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

function fixture(provider = vi.fn(async () => modelReply()), timeoutMs?: number) {
  const connect = vi.fn(() => { throw Error('Unexpected database access') })
  const app = createApp({
    connect, planningProvider: provider, planningTimeoutMs: timeoutMs,
    authenticate: async (c, next) => { c.set('userId', 'fixture-user'); await next() },
  })
  return { app, provider, connect }
}

afterEach(() => vi.unstubAllGlobals())

describe('local AI planning API', () => {
  it('guards disabled and unconfigured environments and requires verified authentication', async () => {
    const { app, provider } = fixture()
    const unconfigured = { ...configured, OPENROUTER_API_KEY: undefined }
    expect(await (await app.request(baseUrl + '/status', {}, unconfigured)).json()).toEqual({ data: { available: false } })
    expect((await app.request(baseUrl + '/plan', post(), unconfigured)).status).toBe(503)
    expect((await app.request(baseUrl + '/plan', post(), { ...configured, AI_PLANNING_ENABLED: 'false' })).status).toBe(404)
    expect((await app.request('https://production.example/api/v1/workflows/ai/plan', post(), configured)).status).toBe(404)
    expect((await app.request(baseUrl + '/plan', post(), { ...configured, HYPERDRIVE: {} as Hyperdrive })).status).toBe(404)
    expect((await createApp({ planningProvider: provider }).request(baseUrl + '/plan', post(), configured)).status).toBe(401)
    expect(provider).not.toHaveBeenCalled()
  })

  it('rejects bad requests, credentials, oversized input and cross-origin calls before invoking a provider', async () => {
    const { app, provider } = fixture()
    for (const brief of [
      { ...request.brief, description: '' },
      { ...request.brief, maxTasks: 99 },
      { ...request.brief, description: 'sk-proj-' + 'F'.repeat(30) },
    ]) expect((await app.request(baseUrl + '/plan', post({ ...request, brief }), configured)).status).toBe(400)
    expect((await app.request(baseUrl + '/plan', post({ ...request, consent: false }), configured)).status).toBe(400)
    expect((await app.request(baseUrl + '/plan', post({ extra: 'x'.repeat(100_000) }), configured)).status).toBe(413)
    expect((await app.request(baseUrl + '/plan', { ...post(), headers: { 'Content-Type': 'application/json', Origin: 'https://other.example' } }, configured)).status).toBe(403)
    expect(provider).not.toHaveBeenCalled()
  })

  it('validates and remaps a model graph without contacting the database', async () => {
    const { app, connect } = fixture()
    const response = await app.request(baseUrl + '/plan', post(), configured)
    expect(response.status).toBe(200)
    const { data } = await response.json() as { data: ReturnType<typeof normalizeModelPlan> }
    expect(data.graph.nodes[0].id).not.toBe('n1')
    expect(data.graph.edges[0].source).toBe(data.graph.nodes[0].id)
    expect(data.graph.edges[0].target).toBe(data.graph.nodes[1].id)
    expect(data.provider).toBe('openrouter')
    expect(data.model).toBe('fixture/planner')
    expect(connect).not.toHaveBeenCalled()
  })

  it('rejects malformed output, duplicate references, cycles, missing endpoints and extra fields', async () => {
    const payload = modelReply()
    const invalid = [
      { ...payload, nodes: [{ ...node('n1'), kind: 'script' }] },
      { ...payload, nodes: [...payload.nodes, node('n2')] },
      { ...payload, edges: [...payload.edges, edge('n2', 'n2')] },
      { ...payload, edges: [edge('n1', 'n9')] },
      { ...payload, nodes: [...payload.nodes, { ...node('n3'), tool: 'write' }] },
      { ...payload, nodes: Array.from({ length: 26 }, (_, i) => node('n' + (i + 1))) },
    ]
    for (const output of invalid) {
      const { app } = fixture(vi.fn(async () => output))
      const response = await app.request(baseUrl + '/plan', post(), configured)
      expect(response.status).toBe(502)
      expect(await response.json()).toMatchObject({ error: { code: 'AI_INVALID' } })
    }
  })

  it('maps refusal and provider errors without leaking details, and limits repeated calls', async () => {
    const provider = vi.fn(async () => { throw Error('private provider body') })
    const { app } = fixture(provider)
    for (let i = 0; i < 5; i++) {
      const response = await app.request(baseUrl + '/plan', post(), configured)
      expect(response.status).toBe(502)
      expect(await response.text()).not.toContain('private provider body')
    }
    expect((await app.request(baseUrl + '/plan', post(), configured)).status).toBe(429)
    expect(provider).toHaveBeenCalledTimes(5)
    const refused = fixture(vi.fn(async () => { throw new PlanningProviderError('refused') }))
    expect((await refused.app.request(baseUrl + '/plan', post(), configured)).status).toBe(422)
  })

  it('aborts a provider on timeout or request cancellation', async () => {
    const provider = vi.fn((_input: unknown, _config: unknown, signal: AbortSignal) =>
      new Promise<never>((_resolve, reject) => signal.addEventListener('abort', () => reject(Error('provider aborted')), { once: true })))
    const { app } = createTestApp(provider, 15)
    const timedOut = await app.request(baseUrl + '/plan', post(), configured)
    expect(timedOut.status).toBe(504)
    expect(provider.mock.calls[0][2].aborted).toBe(true)

    const second = createTestApp(provider, 3000)
    const abort = new AbortController()
    const pending = second.app.request(baseUrl + '/plan', { ...post(), signal: abort.signal }, configured)
    await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(2))
    abort.abort()
    expect((await pending).status).toBe(408)
    expect(provider.mock.calls[1][2].aborted).toBe(true)
  })
})

function createTestApp(provider: typeof openRouterPlanningProvider, timeout: number) {
  return { app: createApp({
    planningProvider: provider, planningTimeoutMs: timeout,
    authenticate: async (c, next) => { c.set('userId', 'fixture-user'); await next() },
  }) }
}

it('sends a strict OpenRouter request without tools, using a mocked transport', async () => {
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({ model: 'fixture/planner', provider: { require_parameters: true, data_collection: 'deny', allow_fallbacks: false }, max_tokens: 4000,
      response_format: { type: 'json_schema', json_schema: { strict: true, schema: { type: 'object', additionalProperties: false } } } })
    expect(body.response_format.json_schema.schema.required).toContain('nodes')
    expect(body.response_format.json_schema.schema.properties.nodes.items.required).toContain('ref')
    expect(body.tools).toBeUndefined()
    expect(body.messages[1].role).toBe('user')
    return Response.json({ choices: [{ finish_reason:'stop', message:{ content: JSON.stringify(modelReply()) } }] })
  })
  vi.stubGlobal('fetch', fetchMock)
  expect(await openRouterPlanningProvider(request, { apiKey: 'fixture-key', model: 'fixture/planner' }, new AbortController().signal)).toEqual(modelReply())
  expect(fetchMock.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/chat/completions')
})

it('rejects incomplete OpenRouter answers, refusals and tool calls',async()=>{
  for(const choice of [
    {finish_reason:'length',message:{content:'{}'}},
    {finish_reason:'stop',message:{content:'{}',tool_calls:[{}]}},
    {finish_reason:'content_filter',message:{content:null}},
    {finish_reason:'stop',message:{content:'invalid json'}},
  ]){
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({choices:[choice]})))
    await expect(openRouterPlanningProvider(request,{apiKey:'fixture',model:'fixture/planner'},new AbortController().signal))
      .rejects.toBeInstanceOf(PlanningProviderError)
  }
})

it('accepts a namespaced free model and rejects URLs and pasted GitHub credentials',async()=>{
  const {app,provider}=fixture()
  const status=async(model:string)=>(await app.request(baseUrl+'/status',{}, {...configured,OPENROUTER_PLANNING_MODEL:model})).json()
  expect(await status('vendor/model:free')).toEqual({data:{available:true,model:'vendor/model:free'}})
  expect(await status('https://example.invalid/model')).toEqual({data:{available:false}})
  const brief={...request.brief,description:'github_pat_'+'X'.repeat(40)}
  expect((await app.request(baseUrl+'/plan',post({...request,brief}),configured)).status).toBe(400)
  expect(provider).not.toHaveBeenCalled()
})

it('caps Gemini calls and output even when the provider is configured',async()=>{
  const {app,provider}=fixture()
  const env={...configured,OPENROUTER_PLANNING_MODEL:'google/gemini-2.5-flash-lite',AI_MAX_OUTPUT_TOKENS:'1800',AI_REQUESTS_PER_MINUTE:'1'}
  expect((await app.request(baseUrl+'/plan',post(),{...env,AI_MAX_OUTPUT_TOKENS:'5000'})).status).toBe(503)
  expect((await app.request(baseUrl+'/plan',post(),env)).status).toBe(200)
  expect(provider).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({model:env.OPENROUTER_PLANNING_MODEL,maxTokens:1800}),expect.anything())
  expect((await app.request(baseUrl+'/plan',post(),env)).status).toBe(429)
  expect(provider).toHaveBeenCalledTimes(1)
})
