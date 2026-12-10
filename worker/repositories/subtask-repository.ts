import { and, asc, eq, sql } from 'drizzle-orm'
import type { CreateSubtask, UpdateSubtask } from '../../shared/schemas/subtasks'
import type { TaskTransaction } from '../db/authenticated-transaction'
import { subtasks, tasks } from '../db/schema'

export function createSubtaskRepository(tx: TaskTransaction, userId: string, taskId: string) {
  const parent = and(eq(tasks.id, taskId), eq(tasks.userId, userId))
  const scope = and(eq(subtasks.taskId, taskId), eq(subtasks.userId, userId))
  const fields = { id: subtasks.id, title: subtasks.title, completedAt: subtasks.completedAt, createdAt: subtasks.createdAt }
  return {
    async parentExists() {
      // Keep the authorized parent present through the child operation.
      const [row] = await tx.select({ id: tasks.id }).from(tasks).where(parent).for('key share')
      return Boolean(row)
    },
    list: () => tx.select(fields).from(subtasks).where(scope).orderBy(asc(subtasks.createdAt), asc(subtasks.id)),
    async create(input: CreateSubtask) {
      const [row] = await tx.insert(subtasks).values({ taskId, userId, title: input.title }).returning(fields)
      return row
    },
    async update(id: string, input: UpdateSubtask) {
      const [row] = await tx.update(subtasks).set({
        title: input.title,
        completedAt: input.completed === undefined ? undefined : input.completed
          ? sql`coalesce(${subtasks.completedAt}, now())` : null,
      }).where(and(scope, eq(subtasks.id, id))).returning(fields)
      return row
    },
    async remove(id: string) {
      const [row] = await tx.delete(subtasks).where(and(scope, eq(subtasks.id, id))).returning({ id: subtasks.id })
      return Boolean(row)
    },
  }
}

export type SubtaskRepository = ReturnType<typeof createSubtaskRepository>
