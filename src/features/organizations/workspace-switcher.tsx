import { TeamLinks } from './team-spaces'
import { WorkspaceLogo } from './workspace-settings'
import { useContext } from 'react'
import { InboxContext } from './use-inbox'
import { Search, Building2, SlidersHorizontal, Tags, Route, ListFilter, ListChecks, FileText, CreditCard, Layers, CircleDot, Inbox, Settings, Check, ChevronsUpDown, FolderKanban, Plus, Users } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'
import { useSpaces,useProjects, remembered, useCurrentWorkspace } from './use-workspaces'

export function WorkspaceSwitcher({ close }: { close: () => void }) {
  const { userId, match, list, orgs, preference, current } = useCurrentWorkspace()
  const inbox = useContext(InboxContext)
  const { isMobile, openMobile } = useSidebar()
  const [params] = useSearchParams()
  const spaces=useSpaces(current?.id,userId)
  const projects = useProjects(current?.id)
  const rows = projects.isSuccess ? projects.data : []
  const activeTab=params.get('view')==='work'?(params.get('tab')??'My issues'):null
  const base = '/organizations/' + current?.id
  const selected = match && !params.has('view') &&
    (params.get('project') ?? rows.find(p => p.id === current?.id)?.id ?? rows[0]?.id)
  function destination(id: string) {
    const last = remembered(preference + ':' + id)
    return '/organizations/' + id + (last ? '?project=' + encodeURIComponent(last) : '')
  }
  if (isMobile && !openMobile) return null
  return <SidebarMenu className="gap-0.5 md:[&_[data-sidebar=menu-button]]:h-7 md:[&_[data-sidebar=menu-button]]:text-[13px]" data-workspace-ready={!!current}>
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton aria-label={'Switch organization, ' + (current?.name ?? 'Organizations')} tooltip="Switch organization">
            {current?<span className="[&>span]:size-6 [&>span]:rounded-md"><WorkspaceLogo path={'/'+current.id} name={current.name}/></span>:<Building2/>}
            <strong className="flex-1 truncate">{current?.name ?? (list.isLoading ? 'Loading…' : 'Choose organization')}</strong>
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
          {current && <DropdownMenuItem asChild><Link to={base+'?view=settings'} onClick={close}><Settings/>Settings{current.ownerId===userId?' & billing':''}</Link></DropdownMenuItem>}
          {current && <DropdownMenuItem asChild><Link to={base+'?view=people'} onClick={close}><Users/>Members &amp; invitations</Link></DropdownMenuItem>}
          <DropdownMenuItem asChild><Link to="/organizations" onClick={close}><Plus />Create or join organization</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
    {current && <>
      {[
        {tab:'Search',icon:Search},{tab:'Inbox',icon:Inbox}, {tab:'My issues',icon:CircleDot}, {tab:'All issues',icon:ListChecks},
        {tab:'Triage',icon:ListFilter},{tab:'All projects',icon:Layers},{tab:'Roadmap',icon:Route},{tab:'Labels',icon:Tags},
      ].map(({tab,icon:Icon})=><SidebarMenuItem key={tab}>
        <SidebarMenuButton asChild tooltip={tab} isActive={!!match && activeTab===tab}>
          <Link to={base+'?view=work&tab='+encodeURIComponent(tab)} onClick={close}><Icon/><span>{tab}</span>
            {tab==='Inbox' && inbox.scope===userId+':'+current.id && inbox.unread>0 &&
              <span className="ml-auto rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground" aria-label={inbox.unread+' unread notifications'}>{inbox.unread}</span>}
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>)}
      <SidebarMenuItem><SidebarMenuButton asChild tooltip="Documents" isActive={!!match && params.get('view')==='documents'}>
        <Link to={base+'?view=documents'} onClick={close}><FileText/><span>Documents</span></Link>
      </SidebarMenuButton></SidebarMenuItem>
      <li className="flex items-center justify-between px-2 pt-1 text-xs font-medium text-muted-foreground group-data-[collapsible=icon]:hidden">
        Projects
        {current.ownerId === userId && <Link aria-label="Create project" className="rounded p-1 hover:bg-muted" onClick={close} to={base + '?new=project'}><Plus className="size-4" /></Link>}
      </li>
      <li className="max-h-44 overflow-y-auto"><SidebarMenu>
        {rows.filter(p=>!spaces.data?.some(s=>s.id===p.id)).map(p => <SidebarMenuItem key={p.id}>
          <SidebarMenuButton asChild isActive={p.id === selected} tooltip={p.name}>
            <Link onClick={close} to={base + '?project=' + p.id}><FolderKanban /><span>{p.name}</span></Link>
          </SidebarMenuButton>
        </SidebarMenuItem>)}
      </SidebarMenu></li>
      {!!spaces.data?.length && <TeamLinks spaces={spaces.data} base={base} close={close}/>}
      <li className="mt-2 border-t pt-2 group-data-[collapsible=icon]:hidden"><span className="px-2 text-xs font-medium text-muted-foreground">Workspace settings</span></li>
      <SidebarMenuItem><SidebarMenuButton asChild tooltip="Settings" isActive={!!match && params.get('view')==='settings'}>
        <Link to={base+'?view=settings'} onClick={close}><Settings/><span>General</span></Link>
      </SidebarMenuButton></SidebarMenuItem>
      {current.ownerId===userId && <SidebarMenuItem><SidebarMenuButton asChild tooltip="Workflow rules" isActive={!!match && params.get('view')==='rules'}>
        <Link to={base+'?view=rules'} onClick={close}><SlidersHorizontal/><span>Workflow rules</span></Link>
      </SidebarMenuButton></SidebarMenuItem>}
      <SidebarMenuItem><SidebarMenuButton asChild tooltip="People" isActive={!!match && params.get('view') === 'people'}>
        <Link to={base + '?view=people'} onClick={close}><Users /><span>People &amp; invitations</span></Link>
      </SidebarMenuButton></SidebarMenuItem>
      {current.ownerId===userId && <SidebarMenuItem>
        <SidebarMenuButton asChild tooltip="Plan & billing" isActive={!!match && params.get('view')==='billing'}>
          <Link to={base+'?view=billing'} onClick={close}><CreditCard/><span>Plan &amp; billing</span></Link>
        </SidebarMenuButton>
      </SidebarMenuItem>}
    </>}
  </SidebarMenu>
}
