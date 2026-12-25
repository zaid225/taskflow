// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WorkspaceSwitcher } from './workspace-switcher'

const fixture = vi.hoisted(() => ({ userId: 'owner', isMobile: false }))

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => fixture.isMobile }))
vi.mock('./workspace-settings', () => ({ WorkspaceLogo: () => null }))
vi.mock('./use-workspaces', () => ({
  remembered: () => undefined,
  useSpaces: () => ({ data: [] }),
  useCurrentWorkspace: () => {
    const current = { id: 'studio', name: 'Studio', ownerId: 'owner' }
    return { ...fixture, current, orgs: [current], match: true, list: {} }
  },
}))

afterEach(() => {
  cleanup()
  Object.assign(fixture, { userId: 'owner', isMobile: false })
})

function renderWorkspace() {
  const close = vi.fn()
  render(<TooltipProvider><MemoryRouter initialEntries={['/organizations/studio?view=work&tab=Views']}>
    <SidebarProvider><SidebarTrigger /><WorkspaceSwitcher close={close} /></SidebarProvider>
  </MemoryRouter></TooltipProvider>)
  return close
}

it('shows only the core workspace links and moves secondary destinations into the menu', async () => {
  renderWorkspace()
  expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual([
    'Search', 'Inbox', 'My issues', 'Issues', 'Reviews', 'Projects', 'Views', 'Documents',
  ])
  expect(screen.getByRole('link', { name: 'Views' }).getAttribute('aria-current')).toBe('page')
  fireEvent.keyDown(screen.getByRole('button', { name: 'Switch organization, Studio' }), { key: 'ArrowDown' })
  const menu = within(await screen.findByRole('menu'))
  expect(menu.getByRole('menuitem', { name: 'Personal tasks' }).getAttribute('href')).toBe('/tasks')
  fireEvent.click(menu.getByRole('menuitem', {name: 'Workspace settings'}))
  expect(screen.queryByRole('link', { name: 'Inbox' })).toBeNull()
  expect(screen.getByRole('link', { name: 'General' }).getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('link', { name: 'Plan & billing' }).getAttribute('href')).toContain('view=billing')
  fireEvent.click(screen.getByRole('link', { name: 'Templates' }))
  expect(screen.getByRole('link', { name: 'Templates' }).getAttribute('aria-current')).toBe('page')
  fireEvent.click(screen.getByRole('link', { name: 'Back to workspace' }))
  expect(screen.getByRole('link', { name: 'Projects' }).getAttribute('aria-current')).toBe('page')
})

it('keeps billing out of the member menu and closes mobile navigation on selection', async () => {
  Object.assign(fixture, { userId: 'member', isMobile: true })
  const close = renderWorkspace()
  expect(screen.queryByRole('link', { name: 'Issues' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Toggle Sidebar' }))
  const issues = screen.getByRole('link', { name: 'Issues' })
  expect(issues.getAttribute('href')).toContain('tab=All%20issues')
  fireEvent.click(issues)
  expect(close).toHaveBeenCalledOnce()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Switch organization, Studio' }), { key: 'ArrowDown' })
  const menu = within(await screen.findByRole('menu'))
  fireEvent.click(menu.getByRole('menuitem', { name: 'Workspace settings' }))
  expect(screen.queryByRole('link', { name: 'Plan & billing' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Automations' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Members & teams' })).toBeTruthy()
})
