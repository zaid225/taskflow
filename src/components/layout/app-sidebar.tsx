import { WorkspaceSwitcher } from '@/features/organizations/workspace-switcher'
import { ListChecks } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { activeNavigationPath, personalNavigation } from '@/app/navigation'
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from '@/components/ui/sidebar'

export function AppSidebar({ authenticated, onMobileClose }: { authenticated: boolean; onMobileClose: () => void }) {
  const { pathname, search } = useLocation()
  const active = activeNavigationPath(pathname, search)
  const workspaceEnabled = authenticated && import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true'
  const { isMobile, setOpenMobile } = useSidebar()

  return (
    <Sidebar variant="inset" collapsible="icon" className="border-sidebar-border" onMobileClose={onMobileClose}>
      <SidebarHeader className="pb-0">
        <div className="flex h-9 items-center gap-2.5 px-1">
          <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
            <ListChecks className="size-4" aria-hidden="true" />
          </span>
          <span className="text-sm font-semibold tracking-tight group-data-[collapsible=icon]:sr-only">TaskFlow</span>
        </div>
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {workspaceEnabled ? <SidebarGroup>
          <nav aria-label="Workspace">
            <WorkspaceSwitcher close={() => { if (isMobile) setOpenMobile(false) }} />
          </nav>
        </SidebarGroup> : <SidebarGroup>
          <SidebarGroupLabel>Personal</SidebarGroupLabel>
          <nav aria-label="Personal">
            <SidebarMenu>
              {personalNavigation.map(({ to, title, icon: Icon }) => (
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
        </SidebarGroup>}
      </SidebarContent>
    </Sidebar>
  )
}
