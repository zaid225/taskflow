// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import type { Discussion } from '../../../shared/schemas/discussion'
import DiscussionPanel from './discussion-panel'

const socket = vi.hoisted(() => ({
  create: vi.fn(), channel: vi.fn(), on: vi.fn(), subscribe: vi.fn(), remove: vi.fn(), disconnect: vi.fn(),
}))
vi.mock('@supabase/supabase-js', () => ({ createClient: socket.create }))
vi.mock('@clerk/react', () => {
  const auth = { userId: 'user_Example', getToken: async () => 'fixture' }
  return { useAuth: () => auth }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })
const id = '10000000-0000-4000-8000-000000000001'
const empty: Discussion = { title: 'First ticket', isOwner: true, comments: [], project: null, subtasks: [] }

function mount() {
  const cache = new QueryClient()
  render(<MemoryRouter><QueryClientProvider client={cache}><DiscussionPanel id={id} /></QueryClientProvider></MemoryRouter>)
  return cache
}
it('previews the selected promotion before committing the conversion', async () => {
  const row = { id, title: 'Original subtask', completed: false }
  const writes: unknown[] = []
  vi.stubGlobal('fetch', async (_path: string, options: RequestInit) => {
    if (!options.body) return Response.json({ data: { ...empty, subtasks: [row] } })
    writes.push(JSON.parse(String(options.body)))
    return new Response(null, { status: 204 })
  })
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Create project from ticket' }))
  fireEvent.click(screen.getByRole('checkbox', { name: row.title }))
  expect(writes).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Create project · 2 tickets' }))
  await waitFor(() => expect(writes).toEqual([{ type: 'project', name: empty.title, promotions: [row] }]))
})
it('preserves a failed draft for retry and hides private content after access is revoked', async () => {
  let allowed = true
  const attempts: string[] = []
  vi.stubGlobal('fetch', async (_path: string, options: RequestInit) => {
    if (!allowed) return Response.json({ error: { code: 'TASK_NOT_FOUND' } }, { status: 404 })
    if (!options.body) return Response.json({ data: { ...empty, isOwner: false } })
    attempts.push(JSON.parse(String(options.body)).id)
    return attempts.length === 1 ? new Response(null, { status: 500 }) : new Response(null, { status: 204 })
  })
  const cache = mount()
  const field = await screen.findByLabelText('New comment') as HTMLTextAreaElement
  expect(screen.queryByText('Create project from ticket')).toBeNull()
  fireEvent.change(field, { target: { value: 'Check this note' } })
  const post = screen.getByRole('button', { name: 'Post comment' }) as HTMLButtonElement
  fireEvent.click(post)
  await waitFor(() => { expect(attempts.length).toBe(1); expect(post.disabled).toBe(false) })
  expect(field.value).toBe('Check this note')
  fireEvent.click(post)
  await waitFor(() => expect(field.value).toBe(''))
  expect(attempts[0]).toEqual(attempts[1])
  allowed = false
  await cache.invalidateQueries()
  await screen.findByRole('alert')
  expect(screen.queryByText(empty.title)).toBeNull()
})

it('subscribes privately and rechecks the API on a broadcast or reconnect', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.invalid')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'test-only')
  socket.create.mockReturnValue({ channel: socket.channel, removeChannel: socket.remove, realtime: { disconnect: socket.disconnect } })
  const channel = { on: socket.on, subscribe: socket.subscribe }
  socket.channel.mockReturnValue(channel)
  socket.on.mockReturnValue(channel)
  socket.subscribe.mockReturnValue(channel)
  socket.remove.mockResolvedValue('ok')
  let title = 'First ticket'
  vi.stubGlobal('fetch', async () => Response.json({ data: { ...empty, title } }))
  mount()
  await screen.findByText(title)
  await waitFor(() => expect(socket.channel).toHaveBeenCalledWith('taskflow:ticket:' + id, { config: { private: true } }))
  title = 'Authorized refresh'
  socket.on.mock.calls[0][2]({ payload: { title: 'Ignore socket content' } })
  await screen.findByText(title)
  title = 'Reconnected'
  socket.subscribe.mock.calls[0][0]('SUBSCRIBED')
  await screen.findByText(title)
  cleanup()
  await waitFor(() => expect(socket.disconnect).toHaveBeenCalledOnce())
})
