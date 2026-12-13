// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import OrganizationsPage from './organizations-page'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ userId: 'recipient', getToken: async () => 'fixture' }) }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('requires preview and explicit acceptance and keeps owner controls out of the member workspace', async () => {
  const steps: boolean[] = []
  const org = { id: crypto.randomUUID(), name: 'Mobile Launch' }
  const code = 'ab'.repeat(32)
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer fixture')
    if (path.endsWith('/redeem')) {
      const input = JSON.parse(String(init.body))
      expect(input.code).toBe(code)
      steps.push(input.confirm)
      return Response.json({ data: org })
    }
    return Response.json({ data: path.endsWith(org.id) ? { ...org, ownerId: 'owner', people: [], invitations: [] } : [] })
  })
  render(<MemoryRouter initialEntries={['/organizations']}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage />} /></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('Private invitation code'), { target: { value: code } })
  fireEvent.click(screen.getByText('Review invitation'))
  const accept = await screen.findByText('Accept invitation')
  expect(steps).toEqual([false])
  await waitFor(() => expect(accept.closest('fieldset')?.disabled).toBe(false))
  fireEvent.click(accept)
  await screen.findByRole('heading', { name: 'Mobile Launch' })
  expect(steps).toEqual([false, true])
  expect(screen.queryByText('Create private invitation')).toBeNull()
})

it('opens the default project and switches the displayed work without mixing project records', async () => {
  const org=crypto.randomUUID()
  const other=crypto.randomUUID()
  vi.stubGlobal('fetch',async(path:string)=>{
    const data=path.endsWith('/projects')?[{id:org,name:'General',status:'todo'},{id:other,name:'Release',status:'in_progress'}]:
      path.includes('/projects/')?{items:[{id:crypto.randomUUID(),kind:'epic',title:path.endsWith(other)?'Launch epic':'Planning epic',status:'done'}],members:[]}:
      path.endsWith(org)?{id:org,name:'Workspace',ownerId:'owner',people:[],invitations:[]}:[]
    return Response.json({data})
  })
  render(<MemoryRouter initialEntries={['/organizations/'+org]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage/>}/></Routes>
  </QueryClientProvider></MemoryRouter>)
  await screen.findByText('Planning epic')
  fireEvent.change(screen.getByLabelText('Active project'),{target:{value:other}})
  await screen.findByText('Launch epic')
  expect(screen.queryByText('Planning epic')).toBeNull()
})

it('keeps people management separate from the project board and restores the project after switching tabs', async () => {
  const org = crypto.randomUUID()
  const project = crypto.randomUUID()
  const workspace = { id: org, name: 'Studio', ownerId: 'recipient' }
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/projects')) return Response.json({ data: [{ id: project, name: 'Release', status: 'todo' }] })
    if (path.endsWith(project)) return Response.json({ data: { items: [], members: [] } })
    if (path.endsWith(org)) return Response.json({ data: { ...workspace, people: [], invitations: [] } })
    return Response.json({ data: [workspace] })
  })
  render(<MemoryRouter initialEntries={['/organizations/' + org + '?project=' + project]}><QueryClientProvider client={new QueryClient()}>
    <Routes><Route path="organizations/:orgId?" element={<OrganizationsPage />} /></Routes>
  </QueryClientProvider></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name: 'Board' }))
  expect(screen.getByRole('button', { name: 'Board' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByText('Invite by verified email')).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: /People/ }))
  await screen.findByLabelText('Invite by verified email')
  expect(screen.queryByRole('button', { name: 'Board' })).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Projects' }))
  expect((await screen.findByLabelText('Active project') as HTMLSelectElement).value).toBe(project)
})
