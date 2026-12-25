import { LayoutDashboard, ListTodo } from 'lucide-react'

export const personalNavigation = [
  { to: '/dashboard', title: 'Overview', icon: LayoutDashboard },
  { to: '/tasks', title: 'My Tasks', icon: ListTodo },
]

const otherRoutes = [
  { to: '/board', title: 'Board' },
  { to: '/calendar', title: 'Calendar' },
  { to: '/timeline', title: 'Timeline' },
  { to: '/workflows', title: 'Workflows' },
  { to: '/workflows?studio=ai', title: 'AI Planning Studio' },
  { to: '/execution', title: 'Execution Center' },
  { to: '/focus', title: 'My Focus' },
  { to: '/profile', title: 'Profile' },
]

const developmentNavigation = import.meta.env.DEV
  ? [{ to: '/design-system', title: 'Design system' }] : []

export const navigation = [...personalNavigation, ...otherRoutes, ...developmentNavigation]

export function activeNavigationPath(pathname: string, search: string) {
  return pathname === '/workflows' && new URLSearchParams(search).get('studio') === 'ai'
    ? '/workflows?studio=ai' : pathname.replace(/\/$/, '') || '/'
}
