// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Subtask } from '../../../../shared/schemas/subtasks'
import { taskKeys } from '../api/task-queries'
import { SubtaskSection } from './subtask-section'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'test-session' }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const taskId = '6ecb86a5-9bc7-41f8-a3a7-e9c588062faf'
const timestamp = '2026-11-22T00:00:00.000Z'

it('uses the child API, reports actual progress, and only deletes after confirmation', async () => {
  const rows: Subtask[] = [{ id: 'one', title: 'Prepare test', completedAt: null, createdAt: timestamp }]
  let failNext = false
  const fetchMock = vi.fn(async (path: string, options: RequestInit) => {
    expect(new Headers(options.headers).get('Authorization')).toBe('Bearer test-session')
    if (failNext && options.method) {
      failNext = false
      return Response.json({ error: { code: 'INTERNAL_ERROR' } }, { status: 500 })
    }
    if (options.method === 'POST') {
      const row = { id: 'two', title: JSON.parse(String(options.body)).title, completedAt: null, createdAt: timestamp }
      rows.push(row)
      return Response.json({ data: row }, { status: 201 })
    }
    if (options.method === 'PATCH') {
      const row = rows.find(row => path.endsWith('/' + row.id))!
      const body = JSON.parse(String(options.body))
      if (body.title) row.title = body.title
      if (body.completed !== undefined) row.completedAt = body.completed ? timestamp : null
      return Response.json({ data: row })
    }
    if (options.method === 'DELETE') {
      rows.splice(rows.findIndex(row => path.endsWith('/' + row.id)), 1)
      return new Response(null, { status: 204 })
    }
    return Response.json({ data: rows })
  })
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(taskKeys.item(taskId), { id: taskId, status: 'todo' })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  render(<QueryClientProvider client={client}><SubtaskSection taskId={taskId} /></QueryClientProvider>)

  const checkbox = await screen.findByRole('checkbox', { name: 'Prepare test' })
  failNext = true
  fireEvent.click(checkbox)
  expect((await screen.findByRole('alert')).textContent).toContain('could not complete')
  expect((checkbox as HTMLInputElement).checked).toBe(false)
  fireEvent.click(checkbox)
  await screen.findByText('1 of 1 completed · 100%')
  expect(screen.getByRole('progressbar').getAttribute('value')).toBe('100')
  expect(client.getQueryData(taskKeys.item(taskId))).toMatchObject({ status: 'todo' })
  await waitFor(() => expect((checkbox as HTMLInputElement).disabled).toBe(false))
  fireEvent.click(checkbox)
  await screen.findByText('0 of 1 completed · 0%')
  await waitFor(() => expect((checkbox as HTMLInputElement).disabled).toBe(false))

  fireEvent.change(screen.getByLabelText('New subtask'), { target: { value: 'Add screenshots' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add subtask' }))
  await screen.findByText('0 of 2 completed · 0%')
  const edit = await screen.findByRole('button', { name: 'Edit subtask Add screenshots' })
  await waitFor(() => expect((edit as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(edit)
  fireEvent.change(screen.getByLabelText('Edit subtask title'), { target: { value: 'Review screenshots' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save subtask' }))
  const deleteButton = await screen.findByRole('button', { name: 'Delete subtask Review screenshots' })
  await waitFor(() => expect((deleteButton as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(deleteButton)
  const confirmation = within(screen.getByRole('group', { name: 'Confirm subtask deletion' }))
  expect(fetchMock.mock.calls.filter(([, options]) => options.method === 'DELETE')).toHaveLength(0)
  fireEvent.click(confirmation.getByRole('button', { name: 'Delete subtask' }))
  await screen.findByText('Subtask deleted.')
  expect(screen.queryByText('Review screenshots')).toBeNull()
  expect(invalidate).toHaveBeenCalledWith({ queryKey: taskKeys.subtasks(taskId), exact: true })
})
