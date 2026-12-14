import { z } from 'zod'
export const createOrganization = z.strictObject({ id: z.uuid(), name: z.string().trim().min(2).max(100) })
export const inviteMember = z.strictObject({ email: z.email().max(320) })
export const redeemInvitation = z.strictObject({ code: z.string().regex(/^[a-f0-9]{64}$/), confirm: z.boolean() })
export const orgIdSchema = z.uuid()
export const inviteDigest = z.string().regex(/^[a-f0-9]{64}$/)
export function normalizedEmail(value: string) {
  const [local, domain] = value.trim().split('@')
  return local + '@' + domain.toLowerCase()
}
export interface Organization { id: string; name: string }
export interface Directory extends Organization {
  ownerId: string
  people: { id: string; userId: string }[]
  invitations: { digest: string; email: string }[]
}

export const workspaceSettings = z.strictObject({
  name: createOrganization.shape.name,
  description: z.string().trim().max(500),
})
export type WorkspaceSettings = z.infer<typeof workspaceSettings>
export const logoBytes = 300 * 1024
