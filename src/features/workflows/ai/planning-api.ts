import { z } from 'zod'
import { proposalSchema, type PlanningRequest } from '../../../../shared/workflows/ai-planning'

const root = '/api/v1/workflows/ai'
const error = z.object({ error: z.object({ code: z.string(), message: z.string().max(200) }) })
const status = z.object({ data: z.object({ available: z.boolean(), model: z.string().optional() }) })

export function planningApi(getToken: () => Promise<string | null>) {
  async function request(path: string, signal: AbortSignal, body?: PlanningRequest) {
    const token = await getToken()
    signal.throwIfAborted()
    if (!token) throw Error('Sign in again to use AI planning.')
    const response = await fetch(root + path, {
      method: body ? 'POST' : 'GET', signal,
      headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    })
    const json: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const parsed = error.safeParse(json)
      throw Error(parsed.success ? parsed.data.error.message : 'The planning request could not be completed.')
    }
    return json
  }
  return {
    async status(signal: AbortSignal) { return status.parse(await request('/status', signal)).data },
    async generate(input: PlanningRequest, signal: AbortSignal) {
      return z.object({ data: proposalSchema }).parse(await request('/plan', signal, input)).data
    },
  }
}
