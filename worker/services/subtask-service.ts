import type { CreateSubtask, Subtask, UpdateSubtask } from '../../shared/schemas/subtasks'
import { RequestError, taskNotFound } from '../lib/api-error'
import type { SubtaskRepository } from '../repositories/subtask-repository'

function subtaskNotFound() {
  return new RequestError(404, 'SUBTASK_NOT_FOUND', 'Subtask not found.')
}

export async function createSubtaskService(repository: SubtaskRepository) {
  if (!await repository.parentExists()) throw taskNotFound()
  function serialize(row: Awaited<ReturnType<SubtaskRepository['create']>> | undefined): Subtask {
    if (!row) throw subtaskNotFound()
    return { id: row.id, title: row.title, createdAt: row.createdAt.toISOString(), completedAt: row.completedAt?.toISOString() ?? null }
  }

  return {
    list: async () => (await repository.list()).map(serialize),
    create: async (input: CreateSubtask) => serialize(await repository.create(input)),
    update: async (id: string, input: UpdateSubtask) => serialize(await repository.update(id, input)),
    async remove(id: string) {
      if (!await repository.remove(id)) throw subtaskNotFound()
    },
  }
}

export type SubtaskService = Awaited<ReturnType<typeof createSubtaskService>>
