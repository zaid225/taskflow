import { WorkspaceSwitcher } from '@/features/organizations/workspace-switcher'
import { useState } from 'react'
import { ChevronRight, ListChecks } from 'lucide-react'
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
  const { isMobile, setOpenMobile, state } = useSidebar()
  const [showPlanning,setShowPlanning] = useState(false)
  const foldPlanning = (isMobile || state==='expanded') && !navigationGroups.find(g=>g.label==='Planning')?.items.some(item=>item.to===active)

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
        {authenticated && import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' &&
          <SidebarGroup><WorkspaceSwitcher close={() => { if (isMobile) setOpenMobile(false) }} /></SidebarGroup>}
        {groups.map(({ label, items }) => <SidebarGroup key={label}>
          {label==='Planning' && foldPlanning ?
            <button type="button" className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
              aria-expanded={showPlanning} onClick={()=>setShowPlanning(!showPlanning)}>
              <ChevronRight className={'size-4 '+(showPlanning?'rotate-90':'')}/>Planning tools
            </button> :
          <SidebarGroupLabel>{authenticated && label === 'Workspace' && import.meta.env.VITE_ORGANIZATIONS_ENABLED === 'true' ? 'Personal tasks' : label}</SidebarGroupLabel>}
          <nav hidden={label==='Planning' && foldPlanning && !showPlanning} aria-label={label}>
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
