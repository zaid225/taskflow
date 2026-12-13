import { useAuth } from '@clerk/react'
import { Building2, Check, ChevronsUpDown, FolderKanban, Plus, Users } from 'lucide-react'
import { Link, useMatch, useSearchParams } from 'react-router'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'
import { useProjects, useWorkspaces } from './use-workspaces'

export function WorkspaceSwitcher({ close }: { close: () => void }) {
  const { userId } = useAuth()
  const { isMobile, openMobile } = useSidebar()
  const match = useMatch('/organizations/:orgId')
  const [params] = useSearchParams()
  const list = useWorkspaces()
  const orgs = list.isSuccess ? list.data : []
  const preference = 'taskflow:workspace:v1:' + userId
  function remembered(key: string) {
    try { return sessionStorage.getItem(key) } catch { return null }
  }
  const current = match ? orgs.find(org => org.id === match.params.orgId)
    : orgs.find(org => org.id === remembered(preference)) ?? orgs.find(org => org.ownerId === userId)
  const projects = useProjects(current?.id)
  const rows = projects.isSuccess ? projects.data : []
  const base = '/organizations/' + current?.id
  const selected = match && params.get('view') !== 'people' &&
    (params.get('project') ?? rows.find(p => p.id === current?.id)?.id ?? rows[0]?.id)
  function destination(id: string) {
    const last = remembered(preference + ':' + id)
    return '/organizations/' + id + (last ? '?project=' + encodeURIComponent(last) : '')
  }
  if (isMobile && !openMobile) return null
  return <SidebarMenu>
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton size="lg" aria-label={'Switch organization, ' + (current?.name ?? 'Organizations')} tooltip="Switch organization">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><Building2 className="size-4" /></span>
            <span className="min-w-0 flex-1"><span className="block text-xs text-muted-foreground">Organization</span>
              <strong className="block truncate">{current?.name ?? (list.isLoading ? 'Loading…' : 'Choose organization')}</strong></span>
            <ChevronsUpDown />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {list.isError && <DropdownMenuItem onSelect={() => void list.refetch()}>Retry loading organizations</DropdownMenuItem>}
          {orgs.map(org => <DropdownMenuItem key={org.id} asChild>
            <Link to={destination(org.id)} onClick={close}><Building2 /><span className="truncate">{org.name}</span>
              {org.id === current?.id && <Check className="ml-auto" />}</Link>
          </DropdownMenuItem>)}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild><Link to="/organizations" onClick={close}><Plus />Create or join organization</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
    {current && <>
      <li className="flex items-center justify-between px-2 pt-1 text-xs font-medium text-muted-foreground group-data-[collapsible=icon]:hidden">
        Projects
        {current.ownerId === userId && <Link aria-label="Create project" className="rounded p-1 hover:bg-muted" onClick={close} to={base + '?new=project'}><Plus className="size-4" /></Link>}
      </li>
      <li className="max-h-44 overflow-y-auto"><SidebarMenu>
        {rows.map(p => <SidebarMenuItem key={p.id}>
          <SidebarMenuButton asChild isActive={p.id === selected} tooltip={p.name}>
            <Link onClick={close} to={base + '?project=' + p.id}><FolderKanban /><span>{p.name}</span></Link>
          </SidebarMenuButton>
        </SidebarMenuItem>)}
      </SidebarMenu></li>
      <SidebarMenuItem><SidebarMenuButton asChild tooltip="People" isActive={!!match && params.get('view') === 'people'}>
        <Link to={base + '?view=people'} onClick={close}><Users /><span>People &amp; invitations</span></Link>
      </SidebarMenuButton></SidebarMenuItem>
    </>}
  </SidebarMenu>
}
