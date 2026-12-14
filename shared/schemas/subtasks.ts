import { z } from 'zod'

export const subtaskTitleSchema = z.string().trim().max(160)
  .refine(title => Array.from(title).length >= 3, 'Enter at least 3 characters.')
export const createSubtaskSchema = z.strictObject({ title: subtaskTitleSchema })
export const updateSubtaskSchema = z.strictObject({
  title: subtaskTitleSchema.optional(),
  completed: z.boolean().optional(),
}).refine(input => input.title !== undefined || input.completed !== undefined, 'Provide a title or completion change.')

export type CreateSubtask = z.infer<typeof createSubtaskSchema>
export type UpdateSubtask = z.infer<typeof updateSubtaskSchema>

export type Subtask = {
  id: string
  title: string
  completedAt: string | null
  createdAt: string
}
