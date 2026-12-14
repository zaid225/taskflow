// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { safeDestination } from '@/features/auth/auth-flow'
import type { Task } from '../../../../shared/schemas/tasks'
import { createTaskSchema } from '../../../../shared/schemas/tasks'
import { boardQuery, taskKeys } from '../api/task-queries'
import { duplicateTaskInput } from '../data/task-actions'
import { TaskLinkPage } from './task-link-page'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'test-session' }) }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const id = '6ecb86a5-9bc7-41f8-a3a7-e9c588062faf'
const copyId = '6ecb86a5-9bc7-41f8-a3a7-e9c588062fab'
const timestamp = '2026-11-22T00:00:00.000Z'
const task: Task = {
  id, title: 'Release review', description: 'Copy these details', priority: 'high', dueDate: '2026-11-25',
  status: 'done', completedAt: timestamp, position: 11, createdAt: timestamp, updatedAt: timestamp,
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function mount(fetchMock: typeof fetch, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  vi.stubGlobal('fetch', fetchMock)
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/tasks/' + id]}>
    <Routes>
      <Route path="/tasks/:taskId" element={<TaskLinkPage />} />
      <Route path="/tasks" element={<h1>My Tasks</h1>} />
    </Routes>
  </MemoryRouter></QueryClientProvider>)
  return client
}

it('opens a direct link through the authenticated API and copies only the task URL', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }))
  const fetchMock = vi.fn(async () => Response.json({ data: task }))
  mount(fetchMock)
  const dialog = within(await screen.findByRole('dialog', { name: 'Task details' }))
  expect(await dialog.findByText(task.title)).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/tasks/' + id, expect.objectContaining({
    headers: expect.any(Headers),
  }))
  const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
  expect(new Headers(calls[0][1].headers).get('Authorization')).toBe('Bearer test-session')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  fireEvent.click(dialog.getByRole('button', { name: 'Copy task link' }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(window.location.origin + '/tasks/' + id))
  fireEvent.click(dialog.getByRole('button', { name: 'Close dialog' }))
  expect(await screen.findByRole('heading', { name: 'My Tasks' })).toBeTruthy()
})

it('uses the same 404 UI for an unavailable or foreign task link', async () => {
  mount(async () => Response.json({ error: { code: 'TASK_NOT_FOUND' } }, { status: 404 }))
  expect((await screen.findByRole('alert')).textContent).toBe('This task is no longer available.')
  expect(screen.queryByRole('button', { name: 'Duplicate task' })).toBeNull()
})

it('allows a valid task link after authentication without permitting an external redirect', () => {
  expect(safeDestination('/tasks/' + id)).toBe('/tasks/' + id)
  expect(safeDestination('/tasks/invalid')).toBe('/dashboard')
  expect(safeDestination('//example.test/tasks/' + id)).toBe('/dashboard')
  expect(safeDestination('/\\example.test/tasks/' + id)).toBe('/dashboard')
})

it('creates a new To Do copy and invalidates the existing task query namespace', async () => {
  const client = new QueryClient()
  client.setQueryData(taskKeys.stats, { total: 1 })
  client.setQueryData(taskKeys.list(boardQuery), [task])
  const calendarQuery = taskKeys.list({ sort: 'updatedAt', direction: 'desc' })
  client.setQueryData(calendarQuery, [task])
  const fetchMock = vi.fn< typeof fetch >(async (_path, options) => {
    if (options?.method === 'POST') {
      expect(JSON.parse(String(options.body))).toEqual({
        title: 'Release review (copy)', description: task.description, priority: 'high', dueDate: task.dueDate, status: 'todo',
      })
      return Response.json({ data: { ...task, id: copyId, completedAt: null, position: 0 } }, { status: 201 })
    }
    return Response.json({ data: task })
  })
  mount(fetchMock, client)
  const duplicate = await screen.findByRole('button', { name: 'Duplicate task' })
  fireEvent.click(duplicate)
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Task duplicated'))
  expect(fetchMock.mock.calls.filter(([, opts]) => opts?.method === 'POST').map(([path]) => path)).toEqual(['/api/v1/tasks'])
  expect(client.getQueryData(taskKeys.item(copyId))).toMatchObject({ id: copyId })
  for (const key of [taskKeys.stats, taskKeys.list(boardQuery), calendarQuery]) {
    expect(client.getQueryState(key)?.isInvalidated).toBe(true)
  }
  expect(createTaskSchema.parse(duplicateTaskInput({ ...task, title: 'a'.repeat(152) + '😀extra' })).title.length).toBeLessThanOrEqual(160)
})
