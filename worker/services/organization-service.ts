import type { WorkspaceSettings } from '../../shared/schemas/organizations'
import { normalizedEmail, type Organization } from '../../shared/schemas/organizations'
import type { organizationRepository } from '../repositories/organization-repository'
import { RequestError } from '../lib/api-error'

const unavailable = () => new RequestError(404, 'NOT_FOUND', 'Workspace or invitation unavailable.')
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const digest = async (code: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))))

export function organizationService(repo: ReturnType<typeof organizationRepository>, actor: string) {
  async function owner(id: string) {
    await repo.lock(id)
    const org = await repo.find(id)
    if (!org) throw unavailable()
    if (org.ownerId !== actor) throw new RequestError(403, 'OWNER_REQUIRED', 'Only the organization owner may manage this organization.')
  }
  async function authorize(id: string, write: boolean) {
    if (write) await owner(id)
    else if (!await repo.find(id)) throw unavailable()
  }
  return {
    authorize,
    async audit(id:string,before:string){
      await owner(id)
      return repo.audit(id,before)
    },
    async settings(id: string) {
      await authorize(id, false)
      return repo.settings(id)
    },
    async saveSettings(id: string, input: WorkspaceSettings) {
      await authorize(id, true)
      if (!(await repo.saveSettings(id, input)).length) throw new RequestError(404, 'NOT_FOUND', 'Settings unavailable.')
    },
    list: repo.list,
    async bootstrap() {
      // Serialize first visits across tabs. Joined workspaces do not count as owned.
      await repo.lockIssuer()
      const current = await repo.list()
      if (current.some(org => org.ownerId === actor)) return current
      await repo.create({ id: crypto.randomUUID(), name: 'My workspace' })
      return repo.list()
    },
    async create(input: Organization) {
      await repo.lockIssuer()
      await repo.create(input)
      const org = await repo.find(input.id)
      if (!org || org.ownerId !== actor || org.name !== input.name) throw new RequestError(409, 'CONFLICT', 'Creation request conflicts with an existing workspace.')
      return org
    },
    async directory(id: string) {
      const org = await repo.find(id)
      if (!org) throw unavailable()
      return { ...org, people: await repo.people(id), invitations: org.ownerId === actor ? await repo.pending(id) : [] }
    },
    async invite(id: string, address: string) {
      await owner(id)
      await repo.lockIssuer()
      if (await repo.recentIssues(id) >= 20) throw new RequestError(429, 'INVITE_LIMIT', 'Invitation limit reached. Try later.')
      const email = normalizedEmail(address)
      for (const previous of await repo.pending(id)) if (previous.email === email) await repo.revoke(id, previous.digest)
      const code = hex(crypto.getRandomValues(new Uint8Array(32)))
      await repo.issue(id, email, await digest(code))
      return { code }
    },
    async revoke(id: string, token: string) { await owner(id); await repo.revoke(id, token) },
    async remove(id: string, membership: string) { await owner(id); if (!(await repo.remove(id, membership)).length) throw unavailable() },
    async redeem(code: string, emails: string[], confirm: boolean) {
      const org = await repo.redeem(await digest(code), emails.map(normalizedEmail), confirm)
      if (!org) throw unavailable()
      return org
    },
  }
}
