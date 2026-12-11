import type { Discussion, DiscussionAction } from '../../shared/schemas/discussion'
import { RequestError, taskNotFound } from '../lib/api-error'
import type { DiscussionRepository } from '../repositories/discussion-repository'

function stale() {
  return new RequestError(409, 'DISCUSSION_CHANGED', 'The discussion has changed. Refresh and review your selection.')
}

export function discussionService(repo: DiscussionRepository, actor: string, id: string) {
  async function visibleTicket() {
    const ticket = await repo.ticket()
    if (!ticket) throw taskNotFound()
    return ticket
  }
  async function read(): Promise<Discussion> {
    const ticket = await visibleTicket()
    const isOwner = actor === ticket.owner
    const project = await repo.project()
    const tickets = project ? await repo.tickets(project.id) : []
    const visibleLinks = new Set(tickets.map(ticket => ticket.id))
    const comments = await repo.comments()
    return {
      title: ticket.title, isOwner,
      project: project && {
        ...project, tickets,
        members: isOwner ? (await repo.members(project.id)).map(row => row.id) : [],
      } || null,
      subtasks: isOwner && !project ? (await repo.subtasks.list()).map(row => ({
        id: row.id, title: row.title, completed: Boolean(row.completedAt),
      })) : [],
      comments: comments.map(row => ({
        id: row.id, body: row.body, authorId: row.authorId, parentId: row.parentId,
        linkedTaskId: isOwner || (row.linkedTaskId && visibleLinks.has(row.linkedTaskId)) ? row.linkedTaskId : null,
        createdAt: row.createdAt.toISOString(), resolvedAt: row.resolvedAt?.toISOString() ?? null,
      })),
    }
  }
  async function change(input: DiscussionAction) {
    await repo.lockWrites((await visibleTicket()).owner)
    const ticket = await visibleTicket()
    if (input.type === 'post') {
      const existing = await repo.comment(input.id)
      if (!existing && input.parentId) {
        const root = await repo.comment(input.parentId)
        if (!root || root.parentId || root.resolvedAt) throw stale()
      }
      if (!existing) await repo.post(input.id, input.body, input.parentId)
      const saved = existing ?? await repo.comment(input.id)
      if (!saved || saved.authorId !== actor || saved.body !== input.body || saved.parentId !== input.parentId) throw stale()
      return
    }
    if (actor !== ticket.owner) throw new RequestError(403, 'OWNER_REQUIRED', 'Only the ticket owner can do that.')
    const project = await repo.project()
    switch (input.type) {
      case 'project': {
        if (project) {
          if (project.id !== id) throw stale()
          return
        }
        await repo.lockSource()
        const source = await repo.subtasks.list()
        const unique = new Set(input.promotions.map(row => row.id))
        if (unique.size !== input.promotions.length) throw stale()
        for (const selected of input.promotions) {
          const row = source.find(item => item.id === selected.id)
          if (!row || row.title !== selected.title || Boolean(row.completedAt) !== selected.completed) throw stale()
        }
        await repo.createProject(input.name)
        await repo.attach(id, id)
        for (const row of input.promotions) {
          const child = await repo.tasks.create({ title: row.title, status: row.completed ? 'done' : 'todo' })
          await repo.attach(id, child.id)
          await repo.subtasks.remove(row.id)
        }
        break
      }
      case 'membership':
        if (!project || actor === input.memberId) throw stale()
        if (input.grant) await repo.addMember(project.id, input.memberId)
        else await repo.removeMember(project.id, input.memberId)
        break
      case 'resolve': {
        const root = await repo.comment(input.id)
        if (!root || root.parentId) throw stale()
        await repo.updateComment(input.id, { resolvedAt: input.resolved ? root.resolvedAt ?? new Date() : null })
        break
      }
      case 'follow-up': {
        const row = await repo.comment(input.id)
        if (!row) throw stale()
        if (row.linkedTaskId) return
        const created = await repo.tasks.create({ title: input.title, description: row.body + '\n\nSource: /discussion/' + id + '#comment-' + row.id })
        if (project) await repo.attach(project.id, created.id)
        await repo.updateComment(row.id, { linkedTaskId: created.id })
        break
      }
    }
  }
  return { read, change }
}
