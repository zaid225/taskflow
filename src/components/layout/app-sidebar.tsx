import { WorkspaceSwitcher } from '@/features/organizations/workspace-switcher'
import { ListChecks } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { activeNavigationPath, developmentNavigation, navigationGroups } from '@/app/navigation'
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from '@/components/ui/sidebar'

export function AppSidebar({ authenticated, onMobileClose }: { authenticated: boolean; onMobileClose: () => void }) {
  const { pathname, search } = useLocation()
  const active = activeNavigationPath(pathname, search)
  const workspace = authenticated ? navigationGroups : [{ ...navigationGroups[0], items: navigationGroups[0].items.filter(item => item.to !== '/timeline') }]
  const groups = [...workspace, ...(developmentNavigation.length ? [{ label: 'Development', items: developmentNavigation }] : [])]
  const { isMobile, setOpenMobile } = useSidebar()

  return (
    <Sidebar collapsible="icon" className="border-sidebar-border" onMobileClose={onMobileClose}>
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex h-9 items-center gap-2.5 px-1">
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-sidebar-accent text-sidebar-accent-foreground">
            <ListChecks className="size-4" aria-hidden="true" />
          </span>
          <span className="font-semibold group-data-[collapsible=icon]:sr-only">TaskFlow</span>
        </div>
        {authenticated && import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' &&
          <WorkspaceSwitcher close={() => { if (isMobile) setOpenMobile(false) }} />}
      </SidebarHeader>
      <SidebarContent>
        {groups.map(({ label, items }) => <SidebarGroup key={label}>
          <SidebarGroupLabel>{authenticated && label === 'Workspace' && import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' ? 'Personal tasks' : label}</SidebarGroupLabel>
          <nav aria-label={label}>
            <SidebarMenu>
              {items.map(({ to, title, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton
                    asChild
                    isActive={active === to || (to === '/tasks' && pathname.startsWith('/tasks/'))}
                    tooltip={title}
                    className="data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring"
                  >
                    <Link
                      to={to}
                      aria-current={active === to ? "page" : undefined}
                      aria-label={title}
                      onClick={(event) => {
                        if (isMobile && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
                          setOpenMobile(false)
                        }
                      }}
                    >
                      <Icon aria-hidden="true" />
                      <span>{title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </nav>
        </SidebarGroup>)}
      </SidebarContent>
    </Sidebar>
  )
}
