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

const teamIdentity = {id:z.uuid(), revision:z.int().positive()}
export const teamAction=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('save'), existing:z.strictObject(teamIdentity).optional(),
    space:z.strictObject({prefix:z.string().trim().toUpperCase().regex(/^[A-Z]{2,6}$/).refine(s=>s!=='TF'),
      private:z.boolean(), guests:z.array(z.uuid()).max(100).refine(ids=>new Set(ids).size===ids.length),
      managers:z.array(z.uuid()).max(100).refine(ids=>new Set(ids).size===ids.length).optional()}).optional(),
    name:z.string().trim().min(2).max(64), members:z.array(z.uuid()).max(100).refine(ids=>new Set(ids).size===ids.length)}),
  z.strictObject({action:z.literal('delete'),...teamIdentity}),
  z.strictObject({action:z.literal('grant'),...teamIdentity,project:z.uuid()}),
])
export type TeamAction=z.infer<typeof teamAction>
export type Space={id:string;name:string;prefix:string;editor:boolean}
export type WorkspaceTeam={space?:{prefix:string;private:boolean;guests:string[];managers?:string[]};id:string;revision:number;name:string;members:string[]}
