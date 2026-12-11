import { z } from 'zod'

const title = z.string().trim().min(3).max(160)
export const memberId = z.string().regex(/^user_[a-zA-Z0-9]+$/).max(255)
export const promotion = z.strictObject({ id: z.uuid(), title, completed: z.boolean() })
export const discussionAction = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('post'), id: z.uuid(), body: z.string().trim().min(1).max(4000), parentId: z.uuid().nullable() }),
  z.strictObject({ type: z.literal('resolve'), id: z.uuid(), resolved: z.boolean() }),
  z.strictObject({ type: z.literal('follow-up'), id: z.uuid(), title }),
  z.strictObject({ type: z.literal('project'), name: title, promotions: z.array(promotion).max(50) }),
  z.strictObject({ type: z.literal('membership'), memberId, grant: z.boolean() }),
])
export type DiscussionAction = z.infer<typeof discussionAction>
export interface Discussion {
  title: string
  isOwner: boolean
  project: { id: string; name: string; members: string[]; tickets: { id: string; title: string }[] } | null
  subtasks: z.infer<typeof promotion>[]
  comments: {
    id: string; parentId: string | null; body: string; authorId: string; createdAt: string
    resolvedAt: string | null; linkedTaskId: string | null
  }[]
}
