// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { safeDestination } from '@/features/auth/auth-flow'
import { taskKeys } from '@/features/tasks/api/task-queries'
import { ExecutionPage } from './execution-page'
import { FocusPage } from './focus-page'
import { readFocus, writeFocus } from './focus-storage'
import { TimelinePage } from './timeline-page'

const identity = vi.hoisted(() => ({ userId: 'alice', getToken: async () => 'mock-token' }))
vi.mock('@clerk/react', () => ({ useAuth: () => identity }))
const row = {
  id: '10000000-0000-4000-8000-000000000001', title: 'Read execution notes', status: 'todo', priority: 'high',
  description: null, dueDate: null, position: 0, createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z', completedAt: null,
}
const listURL = '/api/v1/tasks?sort=updatedAt&direction=desc'
const detailURL = '/api/v1/tasks/' + row.id

afterEach(() => {
  cleanup()
  localStorage.clear()
  identity.userId = 'alice'
  vi.unstubAllGlobals()
})

function setup(Page: typeof ExecutionPage, rows = [row]) {
  let activeRows = rows
  const request = vi.fn(async (path: string, options?: RequestInit) => {
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer mock-token')
    if (path === listURL) return Response.json({ data: activeRows })
    if (path === detailURL && options?.method === 'PATCH') {
      const saved = { ...row, ...JSON.parse(String(options.body)) }
      activeRows = [saved]
      return Response.json({ data: saved })
    }
    if (path === detailURL) return Response.json({ data: activeRows[0] })
    throw new Error('Unexpected mocked API request')
  })
  vi.stubGlobal('fetch', request)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const tree = () => <QueryClientProvider client={client}><MemoryRouter><Page /></MemoryRouter></QueryClientProvider>
  const view = render(tree())
  return { request, client, rerender: () => view.rerender(tree()) }
}

it('shows an empty execution view and opens the existing create dialog', async () => {
  setup(ExecutionPage, [])
  expect(await screen.findByText('No tasks yet')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Create task' }))
  expect(screen.getByRole('dialog', { name: 'Create task' })).toBeTruthy()
})

it('opens and edits an owned ticket through the inspector and invalidates other task views', async () => {
  const { client, request } = setup(ExecutionPage)
  client.setQueryData(taskKeys.stats, { total: 1 })
  const open = (await screen.findAllByRole('button', { name: row.title }))[0]
  open.focus()
  fireEvent.click(open)
  const inspector = screen.getByRole('dialog', { name: 'Task details' })
  expect(await within(inspector).findByText(row.title)).toBeTruthy()
  expect(within(inspector).getByText('Updated')).toBeTruthy()
  fireEvent.click(within(inspector).getByRole('button', { name: 'Edit task' }))
  const edit = screen.getByRole('dialog', { name: 'Edit task' })
  fireEvent.change(within(edit).getByLabelText('Title'), { target: { value: 'Updated execution notes' } })
  fireEvent.click(within(edit).getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await screen.findAllByRole('button', { name: 'Updated execution notes' })).toHaveLength(2)
  expect(client.getQueryState(taskKeys.stats)?.isInvalidated).toBe(true)
  expect(request.mock.calls.some(([path, options]) => path === detailURL && options?.method === 'PATCH')).toBe(true)
})

it('supports date navigation and changing the timeline presentation', async () => {
  setup(TimelinePage)
  expect(await screen.findByRole('button', { name: row.title })).toBeTruthy()
  const reference = screen.getByRole('status').textContent
  fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
  expect(screen.getByRole('status').textContent).not.toBe(reference)
  fireEvent.click(screen.getByRole('button', { name: 'List' }))
  expect(screen.getByRole('button', { name: 'List' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Today' }))
  expect(screen.getByRole('status').textContent).toBe(reference)
})

it('persists focus IDs for one account and validates local records', async () => {
  const { rerender } = setup(FocusPage)
  const select = await screen.findByLabelText('Choose a focus task')
  fireEvent.change(select, { target: { value: row.id } })
  fireEvent.click(screen.getByRole('button', { name: 'Add to focus' }))
  expect(readFocus(localStorage, 'alice')).toEqual([row.id])
  expect(readFocus(localStorage, 'bob')).toEqual([])
  expect(() => writeFocus(localStorage, 'alice', [row.id, row.id])).toThrow()
  fireEvent.click(screen.getByRole('button', { name: 'Start timer' }))
  expect(screen.getByRole('button', { name: 'Stop timer' })).toBeTruthy()
  identity.userId = 'bob'
  rerender()
  expect(screen.queryByRole('button', { name: row.title })).toBeNull()
  expect(screen.getByRole('button', { name: 'Start timer' })).toBeTruthy()
})

it('keeps authenticated return destinations same-origin', () => {
  for (const path of ['/execution', '/timeline', '/focus', '/workflows?studio=ai']) expect(safeDestination(path)).toBe(path)
  expect(safeDestination('//example.com/execution')).toBe('/dashboard')
})
