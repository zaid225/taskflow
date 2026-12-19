import { AppShell } from '@/components/layout/app-shell'
import { TaskWorkspace } from '@/features/tasks/task-workspace'

export function WorkspaceLayout() {
  return <TaskWorkspace><AppShell authenticated /></TaskWorkspace>
}
