import { and, asc, eq, exists, or, sql } from 'drizzle-orm'
import type { TaskTransaction } from '../db/authenticated-transaction'
import { projectMembers, projects, projectTickets, tasks, ticketComments } from '../db/schema'
import { createSubtaskRepository } from './subtask-repository'
import { createTaskRepository } from './task-repository'

export function discussionRepository(tx: TaskTransaction, actor: string, ticketId: string) {
  const memberTicket = tx.select({ id: projectTickets.ticketId }).from(projectTickets)
    .innerJoin(projectMembers, eq(projectMembers.projectId, projectTickets.projectId))
    .where(and(eq(projectTickets.ticketId, tasks.id), eq(projectMembers.memberId, actor)))
  const ticketScope = and(eq(tasks.id, ticketId), or(eq(tasks.userId, actor), exists(memberTicket)))
  const threadScope = eq(ticketComments.ticketId, ticketId)
  const members = (projectId: string) => eq(projectMembers.projectId, projectId)
  return {
    async ticket() {
      // Keep the explicit audience check in addition to transaction-scoped RLS.
      const [row] = await tx.select({ title: tasks.title, owner: tasks.userId }).from(tasks).where(ticketScope)
      return row
    },
    lockWrites: (owner: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${owner},0))`),
    lockSource: () => tx.select({ id: tasks.id }).from(tasks).where(and(ticketScope, eq(tasks.userId, actor))).for('update'),
    tasks: createTaskRepository(tx, actor),
    subtasks: createSubtaskRepository(tx, actor, ticketId),
    async project() {
      const [row] = await tx.select({ id: projects.sourceId, name: projects.name }).from(projectTickets)
        .innerJoin(projects, eq(projects.sourceId, projectTickets.projectId)).where(eq(projectTickets.ticketId, ticketId))
      return row
    },
    members: (projectId: string) => tx.select({ id: projectMembers.memberId }).from(projectMembers)
      .where(members(projectId)).orderBy(asc(projectMembers.memberId)),
    tickets: (projectId: string) => tx.select({ id: tasks.id, title: tasks.title }).from(projectTickets)
      .innerJoin(tasks, eq(tasks.id, projectTickets.ticketId)).where(eq(projectTickets.projectId, projectId)).orderBy(tasks.createdAt, tasks.id),
    comments: () => tx.select().from(ticketComments).where(threadScope).orderBy(ticketComments.createdAt, ticketComments.id),
    async comment(id: string) {
      const [row] = await tx.select().from(ticketComments).where(and(threadScope, eq(ticketComments.id, id)))
      return row
    },
    post: (id: string, body: string, parentId: string | null) =>
      tx.execute(sql`insert into ${ticketComments} (id,ticket_id,author_id,body,parent_id)
        values (${id},${ticketId},${actor},${body},${parentId}) on conflict (id) do nothing`),
    updateComment: (id: string, update: { resolvedAt?: Date | null; linkedTaskId?: string }) =>
      tx.update(ticketComments).set(update).where(and(threadScope, eq(ticketComments.id, id))),
    createProject: (name: string) => tx.insert(projects).values({ sourceId: ticketId, ownerId: actor, name }),
    attach: (projectId: string, id: string) => tx.insert(projectTickets).values({ projectId, ticketId: id, ownerId: actor }),
    addMember: (projectId: string, memberId: string) => tx.insert(projectMembers)
      .values({ projectId, memberId, ownerId: actor }).onConflictDoNothing(),
    removeMember: (projectId: string, memberId: string) => tx.delete(projectMembers)
      .where(and(members(projectId), eq(projectMembers.memberId, memberId), eq(projectMembers.ownerId, actor))),
  }
}

export type DiscussionRepository = ReturnType<typeof discussionRepository>
