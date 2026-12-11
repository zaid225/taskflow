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
