import { TeamLinks } from './team-spaces'
import { WorkspaceLogo } from './workspace-settings'
import { useContext } from 'react'
import { alertsEnabled, InboxContext } from './use-inbox'
import { ArrowLeft, Search, Building2, Tags, Route, ListFilter, ListChecks, FileText, GitPullRequest, Layers, CircleDot, Inbox, Settings, Check, ChevronsUpDown, FolderKanban, Plus, Users, ListTodo } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'
import { useSpaces, remembered, useCurrentWorkspace } from './use-workspaces'
import { settingsGroups, settingsViews } from './workspace-settings-links'

const workLinks = [
  {tab:'Search',label:'Search',icon:Search},
  {tab:'Inbox',label:'Inbox',icon:Inbox},
  {tab:'My issues',label:'My issues',icon:CircleDot},
  {tab:'All issues',label:'Issues',icon:ListChecks},
  {tab:'Reviews',label:'Reviews',icon:GitPullRequest},
  {tab:'All projects',label:'Projects',icon:FolderKanban},
  {tab:'Views',label:'Views',icon:Layers},
]

export function WorkspaceSwitcher({ close }: { close: () => void }) {
  const { userId, match, list, orgs, preference, current } = useCurrentWorkspace()
  const inbox = useContext(InboxContext)
  const { isMobile, openMobile } = useSidebar()
  const [params] = useSearchParams()
  const { hash } = useLocation()
  const view = params.get('view')
  const settingsMode = !!match && settingsViews.some(section => section === view)
  const owner = current?.ownerId === userId
  const spaces=useSpaces(settingsMode?undefined:current?.id,userId)
  const activeTab=params.get('view')==='work'?(params.get('tab')??'My issues'):null
  const base = '/organizations/' + current?.id
  const workPath = (tab:string) => base+'?view=work&tab='+encodeURIComponent(tab)
  const documentsActive = !!match && params.get('view')==='documents'
  const reviewsActive = !params.has('view') && (params.get('panel')==='GitHub'||params.has('github'))
  const projectActive = !params.has('view') && !params.has('preview') && !reviewsActive &&
    !spaces.data?.some(space=>space.id===params.get('project'))
  function destination(id: string) {
    const last = remembered(preference + ':' + id)
    return '/organizations/' + id + (last ? '?project=' + encodeURIComponent(last) : '')
  }
  if (isMobile && !openMobile) return null
  if (current && settingsMode) return <SidebarMenu data-workspace-ready>
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip="Back to workspace">
        <Link to={destination(current.id)} onClick={close}><ArrowLeft aria-hidden="true"/><span>Back to workspace</span></Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
    {settingsGroups.map(group=>{
      const links=group.links.filter(link=>(!link.ownerOnly||owner)&&(!link.requiresAlerts||alertsEnabled))
      if(!links.length)return null
      return <SidebarMenuItem key={group.label} className="pt-2">
        <p className="px-2 py-1 text-xs font-medium text-muted-foreground group-data-[collapsible=icon]:sr-only">{group.label}</p>
        <SidebarMenu aria-label={group.label+' settings'}>
          {links.map(({view:target,hash:section,label,icon:Icon})=>{
            const active=view===target && (section ? (hash||'#statuses')===section : true)
            return <SidebarMenuItem key={label}>
              <SidebarMenuButton asChild isActive={active} tooltip={label}>
                <Link to={base+'?view='+target+(section??'')} aria-current={active?'page':undefined} onClick={close}>
                  <Icon aria-hidden="true"/><span>{label}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          })}
        </SidebarMenu>
      </SidebarMenuItem>
    })}
  </SidebarMenu>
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
          <DropdownMenuItem asChild><Link to="/organizations" onClick={close}><Plus />Create or join organization</Link></DropdownMenuItem>
          {current && <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link to={base+'?view=settings'} onClick={close}><Settings/>Workspace settings</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={base+'?view=people'} onClick={close}><Users/>Members &amp; invitations</Link></DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link to={workPath('Triage')} onClick={close}><ListFilter/>Workspace triage</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={workPath('Roadmap')} onClick={close}><Route/>Roadmap</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={workPath('Labels')} onClick={close}><Tags/>Labels</Link></DropdownMenuItem>
          </>}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild><Link to="/tasks" onClick={close}><ListTodo/>Personal tasks</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
    {current && <>
      {workLinks.map(({tab,label,icon:Icon})=>{
        const active=!!match&&(activeTab===tab||(tab==='All projects'&&projectActive)||(tab==='Reviews'&&reviewsActive))
        return <SidebarMenuItem key={tab}>
          <SidebarMenuButton asChild tooltip={label} isActive={active}>
            <Link to={workPath(tab)} onClick={close} aria-current={active?'page':undefined}><Icon aria-hidden="true"/><span>{label}</span>
              {tab==='Inbox' && inbox.scope===userId+':'+current.id && inbox.unread>0 &&
                <span className="ml-auto rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground" aria-label={inbox.unread+' unread notifications'}>{inbox.unread}</span>}
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      })}
      <SidebarMenuItem><SidebarMenuButton asChild tooltip="Documents" isActive={documentsActive}>
        <Link to={base+'?view=documents'} onClick={close} aria-current={documentsActive?'page':undefined}><FileText aria-hidden="true"/><span>Documents</span></Link>
      </SidebarMenuButton></SidebarMenuItem>
      {!!spaces.data?.length && <TeamLinks spaces={spaces.data} base={base} close={close}/>}
    </>}
  </SidebarMenu>
}
