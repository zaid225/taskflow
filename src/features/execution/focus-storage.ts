import { z } from 'zod'

export const maxFocusTasks = 5
const schema = z.strictObject({
  version: z.literal(1),
  ids: z.array(z.uuid()).max(maxFocusTasks).refine(ids => new Set(ids).size === ids.length),
})
const key = (userId: string) => 'taskflow:focus:v1:' + encodeURIComponent(userId)

export function readFocus(storage: Storage, userId: string) {
  const raw = storage.getItem(key(userId))
  if (!raw) return []
  if (raw.length > 512) throw new Error('Invalid focus selection')
  return schema.parse(JSON.parse(raw)).ids
}

export function writeFocus(storage: Storage, userId: string, ids: string[]) {
  storage.setItem(key(userId), JSON.stringify(schema.parse({ version: 1, ids })))
}
