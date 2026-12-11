import { Building2, Activity, CalendarDays, Columns3, Focus, LayoutDashboard, ListTodo, PanelsTopLeft, Sparkles, Timer, UserRound, Workflow } from 'lucide-react'

export const navigationGroups = [
  { label: 'Workspace', items: [
    { to: '/dashboard', title: 'Overview', icon: LayoutDashboard },
    { to: '/tasks', title: 'My Tasks', icon: ListTodo },
    { to: '/board', title: 'Board', icon: Columns3 },
    { to: '/calendar', title: 'Calendar', icon: CalendarDays },
    { to: '/timeline', title: 'Timeline', icon: Timer },
  ] },
  { label: 'Planning', items: [
    { to: '/workflows', title: 'Workflows', icon: Workflow },
    { to: '/workflows?studio=ai', title: 'AI Planning Studio', icon: Sparkles },
    { to: '/execution', title: 'Execution Center', icon: Activity },
  ] },
  { label: 'Personal', items: [
    { to: '/focus', title: 'My Focus', icon: Focus },
    ...(import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' ? [{to: '/organizations', title: 'Organizations', icon: Building2}] : []),
    { to: '/profile', title: 'Profile', icon: UserRound },
  ] },
]

export const developmentNavigation = import.meta.env.DEV
  ? [{ to: '/design-system', title: 'Design system', icon: PanelsTopLeft }] : []

export const navigation = [...navigationGroups.flatMap(group => group.items), ...developmentNavigation]

export function activeNavigationPath(pathname: string, search: string) {
  return pathname === '/workflows' && new URLSearchParams(search).get('studio') === 'ai'
    ? '/workflows?studio=ai' : pathname.replace(/\/$/, '') || '/'
}
