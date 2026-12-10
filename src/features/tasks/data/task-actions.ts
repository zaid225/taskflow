import type { CreateTask, Task } from '../../../../shared/schemas/tasks'

export function taskDetailsPath(id: string) {
  return '/tasks/' + encodeURIComponent(id)
}

export function duplicateTaskInput(task: Task): CreateTask {
  const suffix = ' (copy)'
  const title = task.title.trim().slice(0, 160 - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd()
  return { title: title + suffix, description: task.description, priority: task.priority, dueDate: task.dueDate, status: 'todo' }
}
