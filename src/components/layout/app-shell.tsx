import { WorkspaceNotifications } from '@/features/organizations/workspace-notifications'
import { Fragment, useEffect, useRef } from 'react'
import { matchPath, Outlet, useLocation } from 'react-router'
import { activeNavigationPath, navigation } from '@/app/navigation'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AppHeader } from './app-header'
import { AppSidebar } from './app-sidebar'

function organizationTitle(search:string) {
  const params=new URLSearchParams(search)
  const tab=params.get('tab')??'My issues'
  if(params.get('view')==='work' && ['My issues','All issues','All projects','Labels','Inbox','Triage','Roadmap','Search','Views','Reviews'].includes(tab)) return tab
  if(!params.has('view')&&(params.get('panel')==='GitHub'||params.has('github'))) return 'GitHub reviews'
  switch(params.get('view')){
    case 'people': return 'Members'
    case 'settings': return 'Workspace settings'
    case 'billing': return 'Plan & billing'
    case 'notifications': return 'Notification preferences'
    case 'documents': return 'Documents'
    case 'rules': return 'Workflow rules'
    default: return params.has('issue')?'Issue details':params.has('project')?'Project':'Organizations'
  }
}

export function AppShell({ authenticated = false }: { authenticated?: boolean }) {
  const { pathname, search } = useLocation()
  const sidebarTrigger = useRef<HTMLButtonElement>(null)
  const title = navigation.find(({ to }) => to === activeNavigationPath(pathname, search))?.title
    ?? (import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' && matchPath('/organizations/:orgId?', pathname) ? organizationTitle(search) : import.meta.env.VITE_COLLABORATION_ENABLED === 'true' && matchPath('/discussion/:taskId', pathname) ? 'Ticket discussion' : pathname === '/' ? 'Overview' : pathname === '/profile' ? 'Profile' : matchPath('/tasks/:taskId', pathname) ? 'Task details' : 'Page not found')

  useEffect(() => {
    document.title = `${title} | TaskFlow`
  }, [title])

  const Notifications = authenticated && import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' ? WorkspaceNotifications : Fragment
  return (
    <Notifications>
    <TooltipProvider>
      <SidebarProvider>
        <a href="#workspace" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:p-2">
          Skip to content
        </a>
        <AppSidebar authenticated={authenticated} onMobileClose={() => sidebarTrigger.current?.focus()} />
        <SidebarInset id="workspace" tabIndex={-1} className="min-w-0 md:ring-1 md:ring-border">
          <AppHeader title={title} sidebarTrigger={sidebarTrigger} authenticated={authenticated} />
          <div className="workspace-content mx-auto w-full min-w-0 px-3 py-4 sm:px-5 lg:px-6 lg:py-5">
            <Outlet />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
    </Notifications>
  )
}
