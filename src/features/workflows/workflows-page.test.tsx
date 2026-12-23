// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { taskKeys } from '@/features/tasks/api/task-queries'
import { readDraft } from './storage'
import { WorkflowsPage } from './workflows-page'

const session = vi.hoisted(() => ({ userId: 'test-alice', getToken: async () => 'test-token' }))
vi.mock('@clerk/react', () => ({ useAuth: () => session }))
vi.mock('./workflow-canvas', () => ({
  WorkflowCanvas: () => <button type="button">Canvas keyboard target</button>,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  localStorage.clear()
  session.userId = 'test-alice'
})

function mount() {
  const client = new QueryClient()
  const element = () => <QueryClientProvider client={client}><MemoryRouter><WorkflowsPage /></MemoryRouter></QueryClientProvider>
  const result = render(element())
  return { client, rerender: () => result.rerender(element()) }
}

it('supports keyboard connection alternatives, undo and redo, and scoped restore', () => {
  const { rerender } = mount()
  fireEvent.change(screen.getByLabelText('Step to add'), { target: { value: 'start' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add step' }))
  fireEvent.change(screen.getByLabelText('Step to add'), { target: { value: 'task' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add step' }))
  const selector = screen.getByLabelText('Select a step or connection') as HTMLSelectElement
  const start = [...selector.options].find(option => option.text === 'Start')!.value
  const task = [...selector.options].find(option => option.text === 'Task')!.value
  fireEvent.change(selector, { target: { value: start } })
  fireEvent.change(screen.getByLabelText('Connection target'), { target: { value: task.slice(5) } })
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  expect(screen.getByText('Valid workflow · 1 task step.')).toBeTruthy()
  fireEvent.change(selector, { target: { value: task } })
  fireEvent.keyDown(screen.getByRole('button', { name: 'Canvas keyboard target' }), { key: 'Delete' })
  expect(screen.getByText('Valid workflow · 0 task steps.')).toBeTruthy()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Canvas keyboard target' }), { key: 'z', ctrlKey: true })
  expect(screen.getByText('Valid workflow · 1 task step.')).toBeTruthy()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Canvas keyboard target' }), { key: 'z', metaKey: true, shiftKey: true })
  expect(screen.getByText('Valid workflow · 0 task steps.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
  expect(readDraft(localStorage, 'test-alice')?.graph.edges).toHaveLength(1)
  session.userId = 'test-bob'
  rerender()
  expect(screen.getByText('Add a Start step.')).toBeTruthy()
  session.userId = 'test-alice'
  rerender()
  expect(screen.getByText('Saved draft restored.')).toBeTruthy()
  expect(screen.getByText('Valid workflow · 1 task step.')).toBeTruthy()
})

it('requires confirmation and maps the reviewed draft to the authenticated API before invalidating tasks', async () => {
  vi.stubEnv('VITE_WORKFLOW_TASK_CREATION', 'true')
  vi.stubGlobal('navigator', Object.create(window.navigator, {
    locks: { value: { request: async (_key: string, _opts: unknown, callback: (lock: object) => Promise<void>) => callback({}) } },
  }))
  const api = vi.fn(async (path: string, options?: RequestInit) => {
    expect(path).toBe('/api/v1/tasks')
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer test-token')
    expect(JSON.parse(String(options?.body))).toEqual({
      title: 'Review the implementation', status: 'todo', description: null, dueDate: null, priority: 'medium',
    })
    return Response.json({ data: { id: '10000000-0000-4000-8000-000000000001' } }, { status: 201 })
  })
  vi.stubGlobal('fetch', api)
  const { client } = mount()
  client.setQueryData(taskKeys.stats, { total: 0 })
  fireEvent.click(screen.getByRole('button', { name: 'Load template' }))
  fireEvent.click(screen.getByRole('button', { name: 'Generate Ticket Drafts' }))
  const review = within(screen.getByRole('region', { name: 'Ticket review' }))
  const includes = review.getAllByRole('checkbox', { hidden: true })
  expect(includes).toHaveLength(3)
  includes.slice(1).forEach(box => fireEvent.click(box))
  const firstSummary = review.getByText('Write acceptance criteria', { selector: 'summary' })
  fireEvent.click(firstSummary)
  fireEvent.change(within(firstSummary.closest('details')!).getByLabelText('Title'), { target: { value: 'Review the implementation' } })
  fireEvent.click(review.getByRole('button', { name: 'Create selected tasks' }))
  let dialog = within(screen.getByRole('alertdialog', { name: 'Create 1 task?' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(api).not.toHaveBeenCalled()
  fireEvent.click(review.getByRole('button', { name: 'Create selected tasks' }))
  dialog = within(screen.getByRole('alertdialog', { name: 'Create 1 task?' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm task creation' }))
  expect(await review.findByRole('link', { name: 'Open created task' })).toBeTruthy()
  await waitFor(() => expect(client.getQueryState(taskKeys.stats)?.isInvalidated).toBe(true))
  expect(api).toHaveBeenCalledTimes(1)
  expect((review.getByRole('button', { name: 'Create selected tasks' }) as HTMLButtonElement).disabled).toBe(true)
})

it('reviews a deterministic proposal, confirms replacement, records approval, and undoes the canvas change', async () => {
  const requests = vi.fn(async (path: string) => {
    expect(path).toBe('/api/v1/workflows/ai/status')
    return Response.json({ data: { available: false } })
  })
  vi.stubGlobal('fetch', requests)
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Load template' }))
  expect(screen.getByText('Valid workflow · 3 task steps.')).toBeTruthy()
  fireEvent.click(screen.getByText('AI Planning Studio', { selector: 'summary' }))
  const studio = within(await screen.findByRole('region', { name: 'AI Planning Studio' }))
  fireEvent.click(studio.getByRole('button', { name: 'Preview built-in example' }))
  expect(screen.getByText('Valid workflow · 3 task steps.')).toBeTruthy()
  fireEvent.click(studio.getByRole('button', { name: 'Review Proposal' }))
  const review = within(screen.getByRole('region', { name: 'Review proposal' }))
  expect(review.getByText('Deterministic example')).toBeTruthy()
  fireEvent.click(review.getByRole('button', { name: 'Replace Canvas' }))
  let alert = within(screen.getByRole('alertdialog', { name: 'Replace the canvas?' }))
  fireEvent.click(alert.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByText('Valid workflow · 3 task steps.')).toBeTruthy()
  fireEvent.click(review.getByRole('button', { name: 'Replace Canvas' }))
  alert = within(screen.getByRole('alertdialog', { name: 'Replace the canvas?' }))
  fireEvent.click(alert.getByRole('button', { name: 'Confirm replacement' }))
  expect(screen.getByText('Valid workflow · 8 task steps.')).toBeTruthy()
  expect(localStorage.getItem('taskflow:planning-history:v1:test-alice')).toContain('Authentication workflow example')
  expect(screen.queryByRole('region', { name: 'Review proposal' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(screen.getByText('Valid workflow · 3 task steps.')).toBeTruthy()
  expect(requests.mock.calls.every(call => call[0] === '/api/v1/workflows/ai/status')).toBe(true)
})

it('requires per-request consent and cancels planning without touching the canvas or task API', async () => {
  const requests = vi.fn(async (path: string, options: RequestInit) => {
    if (path.endsWith('/status')) return Response.json({ data: { available: true, model: 'google/gemini-2.5-flash-lite' } })
    if (!path.endsWith('/plan')) throw Error('Unexpected endpoint')
    return new Promise<Response>((_resolve, reject) => options.signal?.addEventListener('abort', () => reject(Error('Cancelled')), { once: true }))
  })
  vi.stubGlobal('fetch', requests)
  mount()
  fireEvent.click(screen.getByText('AI Planning Studio', { selector: 'summary' }))
  const studio = within(await screen.findByRole('region', { name: 'AI Planning Studio' }))
  if (!studio.queryByText('OpenRouter · google/gemini-2.5-flash-lite')) fireEvent.click(studio.getByRole('button', { name: 'Check provider' }))
  await studio.findByText('OpenRouter · google/gemini-2.5-flash-lite')
  fireEvent.change(studio.getByLabelText('Project or feature description'), { target: { value: 'Build a useful planner.' } })
  expect((studio.getByRole('button', { name: 'Generate Workflow' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(studio.getByRole('checkbox', { name: /potentially billable request/ }))
  fireEvent.click(studio.getByRole('button', { name: 'Generate Workflow' }))
  await waitFor(() => expect(requests.mock.calls.some(([path]) => path.endsWith('/plan'))).toBe(true))
  fireEvent.click(studio.getByRole('button', { name: 'Cancel request' }))
  expect(await studio.findByRole('alert')).toHaveProperty('textContent', 'Planning request cancelled.')
  expect(screen.getByText('Add a Start step.')).toBeTruthy()
  expect(studio.queryByRole('button', { name: 'Review Proposal' })).toBeNull()
  expect(requests.mock.calls.every(([path]) => path.startsWith('/api/v1/workflows/ai/'))).toBe(true)
})

it('presents stages with arrow keys, exits with Escape, and leaves editing history intact', async () => {
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Load template' }))
  fireEvent.click(screen.getByRole('button', { name: 'Present workflow' }))
  const presentation = screen.getByRole('dialog', { name: 'Workflow presentation' })
  expect(within(presentation).getByText(/Stage 1 of/)).toBeTruthy()
  fireEvent.keyDown(presentation, { key: 'ArrowRight' })
  expect(within(presentation).getByText(/Stage 2 of/)).toBeTruthy()
  fireEvent.keyDown(presentation, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText('Valid workflow · 3 task steps.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(screen.getByText('Add a Start step.')).toBeTruthy()
})

it('loads execution mode on demand and returns to the same editable graph', async () => {
  const fetchTasks = vi.fn(async (path: string) => {
    expect(path).toBe('/api/v1/tasks?sort=updatedAt&direction=desc')
    return Response.json({ data: [] })
  })
  vi.stubGlobal('fetch', fetchTasks)
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Load template' }))
  expect(fetchTasks).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Execution' }))
  expect(await screen.findByText('No tickets are linked to this workflow in this browser.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Add step' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Planning' }))
  expect(screen.getByRole('button', { name: 'Add step' })).toBeTruthy()
  expect(screen.getByText('Valid workflow · 3 task steps.')).toBeTruthy()
})

it('rehearses both launch outcomes and rewinds without changing the workflow', async () => {
  mount()
  fireEvent.change(screen.getByLabelText('Starter template'), { target: { value: 'Launch day: go or roll back' } })
  fireEvent.click(screen.getByRole('button', { name: 'Load template' }))
  fireEvent.click(screen.getByRole('button', { name: 'Present workflow' }))
  fireEvent.click(screen.getByRole('button', { name: 'Branch rehearsal' }))
  const view = within(screen.getByRole('region', { name: 'Branch rehearsal' }))
  const click = (name: RegExp) => fireEvent.click(view.getByRole('button', { name }))
  click(/Continue.*metrics/)
  click(/Healthy.*Expand/)
  click(/Continue.*Launch complete/)
  expect(view.getByRole('status').textContent).toBe('Path complete.')
  click(/Back one step/)
  click(/Back one step/)
  click(/Errors rising.*Restore/)
  click(/Continue.*Service recovered/)
  expect(view.getByRole('heading', { name: 'Service recovered' })).toBeTruthy()
  click(/Restart rehearsal/)
  expect(view.getByRole('heading', { name: 'Canary release' })).toBeTruthy()
})
