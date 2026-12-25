import { z } from 'zod'

export const githubSyncActivity = z.object({
  id:z.uuid(),
  issue:z.int().positive(),
  action:z.enum(['closed','reopened']),
  state:z.enum(['queued','processing','retrying','applied','ignored','conflict','failed']),
  receivedAt:z.iso.datetime(),
})

export type GithubSyncActivity = z.infer<typeof githubSyncActivity>
