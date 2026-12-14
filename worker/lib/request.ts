import type { Context } from 'hono'
import type { ZodType } from 'zod'
import type { ApiEnv } from '../middleware/clerk-session'
import { invalidInput, RequestError } from './api-error'

export function parse<T>(schema: ZodType<T>, input: unknown) {
  const result = schema.safeParse(input)
  if (!result.success) throw invalidInput(result.error)
  return result.data
}

export async function readJson(c: Context<ApiEnv>) {
  if (c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send a JSON request body.')
  }
  try {
    return await c.req.json<unknown>()
  } catch {
    throw new RequestError(400, 'INVALID_JSON', 'The request body is not valid JSON.')
  }
}
