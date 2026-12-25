import { WorkspaceTeams } from './workspace-teams'
import { Documents } from './documents'
import { TeamPreview } from './team-spaces'
import { WorkspaceRules } from './workspace-rules'
import { NotificationSettings } from './notification-settings'
import { alertsEnabled } from './use-inbox'
import { settingsViews } from './workspace-settings-links'
import { Box, ChevronDown, FileText, ListTodo, Search, Settings, UserRound } from 'lucide-react'
import { WorkspaceOverview } from './workspace-overview'
import { AnnualPlan } from './annual-plan'
import { SettingsPanel, WorkspaceLogo } from './workspace-settings'
import { useOrganizationApi, useWorkspaces } from './use-workspaces'
import { ProjectWorkspace } from './project-workspace'
import { useAuth } from '@clerk/react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Directory, Organization } from '../../../shared/schemas/organizations'

export default function OrganizationsPage() {
  const { orgId } = useParams()
  return <Workspace key={orgId ?? 'personal'} id={orgId} />
}

function Workspace({ id }: { id?: string }) {
  const { userId } = useAuth()
  const [params] = useSearchParams()
  const { hash } = useLocation()
  const overview = params.get('view') === 'work'
  const docs=params.get('view')==='documents'
  const rules=params.get('view')==='rules'
  const billing = params.get('view') === 'billing'
  const settings = params.get('view') === 'settings'
  const people = params.get('view') === 'people'
  const notifications = params.get('view') === 'notifications'
  const api = useOrganizationApi()
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [issued, setIssued] = useState('')
  const [preview, setPreview] = useState<Organization | null>(null)
  const [memberSearch,setMemberSearch] = useState('')
  const [remove, setRemove] = useState('')
  const scope = ['organizations', userId]
  const list = useWorkspaces()
  const dir = useQuery({ queryKey: [...scope, id], queryFn: () => api<Directory>('/' + id), enabled: !!id, retry: false, staleTime: 0, gcTime: 0, refetchInterval: 15000 })
  const action = useMutation({ mutationFn: (work: () => Promise<void>) => work(), onSettled: () => cache.invalidateQueries({ queryKey: scope }) })
  const data = dir.isSuccess ? dir.data : undefined
  const documentWorkspace = data?.id ?? (dir.isRefetchError && dir.error instanceof TypeError ? dir.data?.id : undefined)
  useEffect(() => {
    if (!data || !userId) return
    try { sessionStorage.setItem('taskflow:workspace:v1:' + userId, data.id) }
    catch { /* Storage is optional. */ }
  }, [data, userId])
  const focusTarget=people?params.get('focus'):null
  const ready=!!data
  useEffect(()=>{
    if(!ready)return
    if(focusTarget==='teams')document.getElementById('workspace-people-heading')?.focus()
    if(focusTarget==='invite')document.getElementById('workspace-invite-email')?.focus()
  },[focusTarget,ready])
  if (!id && params.get('inbox')==='1') {
    if (list.isPending) return <p role="status">Opening your inbox…</p>
    if (list.isError) return <Button onClick={()=>void list.refetch()}>Retry loading inboxes</Button>
    if (list.data.length===1) return <Navigate replace to={'/organizations/'+list.data[0].id+'?view=work&tab=Inbox'}/>
    return <section className="mx-auto max-w-xl space-y-4 py-8">
      <h1 className="text-xl font-semibold">Workspace inboxes</h1>
      <p className="text-sm text-muted-foreground">{list.data.length ? 'Choose a workspace to review your notifications.' : 'No workspaces are available.'}</p>
      {list.data.map(org=><Link className="control-focus block rounded-lg border p-4 hover:bg-muted" key={org.id}
        to={'/organizations/'+org.id+'?view=work&tab=Inbox'}>{org.name} · Open inbox →</Link>)}
      <Button variant="outline" asChild><Link to="/organizations">Manage workspaces</Link></Button>
    </section>
  }
  const managing=settingsViews.some(view=>view===params.get('view'))
  const searching=overview&&params.get('tab')==='Search'
  const base='/organizations/'+id
  const projectTarget=base+(params.has('project')?'?'+new URLSearchParams({project:params.get('project')!}):'')
  const owner = !!data && data.ownerId === userId
  return <section className="min-w-0 space-y-4">
    <header className="space-y-3 border-b pb-3">
      <div className="min-w-0">
        {id && <Link to={managing ? projectTarget : '/organizations'} className="control-focus text-sm text-muted-foreground hover:underline">
          {managing ? 'Back to workspace' : 'All workspaces'}
        </Link>}
        <h1 className="flex items-center gap-3 wrap-anywhere text-2xl font-semibold tracking-tight">{data && <WorkspaceLogo name={data.name} path={'/'+data.id}/>}{data?.name ?? 'Workspaces'}</h1>
        {!id && <p className="mt-1 text-sm text-muted-foreground">Open a workspace, create one for your team, or join with an invitation.</p>}
      </div>
      {data && !managing && <div className="flex flex-wrap items-start justify-between gap-2">
        <nav aria-label="Workspace work" className="flex flex-wrap items-center gap-1">
          {[
            {name:'Projects',to:projectTarget,icon:Box,current:!overview&&!docs},
            {name:'My work',to:base+'?view=work',icon:ListTodo,current:overview&&!searching},
            {name:'Documents',to:base+'?view=documents',icon:FileText,current:docs},
            {name:'Search',to:base+'?view=work&tab=Search',icon:Search,current:searching},
          ].map(({name,to,icon:Icon,current})=><Button key={name} asChild size="sm" variant={current?'secondary':'ghost'}>
            <Link to={to} aria-current={current?'page':undefined}><Icon/>{name}</Link>
          </Button>)}
        </nav>
        <details className="w-full rounded-md border sm:w-auto">
          <summary className="control-focus flex cursor-pointer list-none items-center gap-2 rounded-md px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <Settings className="size-4" aria-hidden="true"/>Workspace settings<ChevronDown className="size-4" aria-hidden="true"/>
          </summary>
          <nav aria-label="Workspace administration" className="flex flex-wrap gap-1 border-t p-1 sm:max-w-xs">
            <Button asChild variant="ghost" size="sm"><Link to="?view=people">People &amp; teams</Link></Button>
            <Button asChild variant="ghost" size="sm"><Link to="?view=settings">Organization settings</Link></Button>
            {owner && <Button asChild variant="ghost" size="sm"><Link to="?view=rules">Workflow rules</Link></Button>}
            {owner && <Button asChild variant="ghost" size="sm"><Link to="?view=billing">Billing</Link></Button>}
          </nav>
        </details>
      </div>}
    </header>
    {!id && list.isSuccess && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {list.data.map(org => <Link className="rounded-xl border bg-card p-4 shadow-sm hover:border-primary" key={org.id} to={'/organizations/'+org.id}>
        <strong className="block truncate">{org.name}</strong><span className="text-sm text-muted-foreground">{org.ownerId===userId?'Owner':'Member'} · Open workspace →</span>
      </Link>)}
    </div>}
    {(list.isLoading || dir.isLoading) && <p role="status">Loading workspaces…</p>}
    {(list.isError || dir.isError) && <div role="alert">Workspace unavailable. <Button variant="outline" onClick={() => void cache.invalidateQueries({ queryKey: scope })}>Retry</Button></div>}
    <fieldset disabled={action.isPending} className="min-w-0 space-y-5">
      {!id && <div className="grid gap-4 md:grid-cols-2">
        <form className="space-y-3 rounded-xl border p-4" onSubmit={e => {
          e.preventDefault(); action.mutate(async () => {
            const org = await api<Organization>('', 'POST', { id: requestId, name }); void navigate('/organizations/' + org.id)
          })
        }}>
          <label className="grid gap-2">New organization name<Input placeholder="e.g. Acme Studio" required minLength={2} maxLength={100} value={name} onChange={e => { setName(e.target.value); setRequestId(crypto.randomUUID()) }} /></label>
          <Button disabled={name.trim().length < 2}>Create organization</Button>
        </form>
        <form className="space-y-3 rounded-xl border p-4" onSubmit={e => {
          e.preventDefault(); action.mutate(async () => {
            const org = await api<Organization>('/redeem', 'POST', { code, confirm: !!preview })
            if (preview) { setCode(''); void navigate('/organizations/' + org.id) } else setPreview(org)
          })
        }}>
          <label className="grid gap-2">Private invitation code<Input placeholder="Paste the code from your workspace owner" value={code} autoComplete="off" onChange={e => { setCode(e.target.value.trim()); setPreview(null) }} /></label>
          {preview && <p>Join {preview.name} as a member?</p>}
          <Button disabled={!/^[a-f0-9]{64}$/.test(code)}>{preview ? 'Accept invitation' : 'Review invitation'}</Button>
        </form>
      </div>}
      {data && settings && <SettingsPanel name={data.name} path={'/'+data.id} owner={owner}/>}
      {data && settings && owner && <Button variant="outline" asChild><Link to="?view=billing">Manage plan and billing</Link></Button>}
      {data && notifications && userId && <section aria-labelledby="workspace-notifications-heading">
        <h2 id="workspace-notifications-heading" className="mb-3 text-lg font-semibold">Notification preferences</h2>
        {alertsEnabled ? <NotificationSettings key={userId+data.id} user={userId} org={data.id}/> : <p>Notifications are unavailable for this workspace.</p>}
      </section>}
      {documentWorkspace && docs && userId && <Documents key={userId+documentWorkspace+params.get('doc')}
        initial={params.get('doc')??undefined} org={documentWorkspace} userId={userId} workspaceAvailable={!!data}/>}
      {data && rules && owner && userId && <WorkspaceRules key={userId+data.id} org={data.id} userId={userId} section={hash}/>}
      {data && rules && !owner && <p role="alert">Only the workspace owner can manage rules.</p>}
      {data && billing && !owner && <p role="alert">Only the organization owner can manage billing.</p>}
      {data && billing && owner && userId && <AnnualPlan key={userId+data.id} org={data.id} userId={userId}/>}
      {data && overview && userId && <WorkspaceOverview key={userId+data.id} directory={data} userId={userId}/>}
      {data && userId && !params.has("view") && params.get("preview") && <TeamPreview org={data.id} user={userId} id={params.get("preview")!}/>}
      {data && !params.get("preview") && !managing && !docs && !overview && userId && <ProjectWorkspace directory={data} userId={userId} api={api}/>}
      {data && people && <div className="space-y-4 rounded-xl border bg-card p-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="workspace-people-heading" tabIndex={-1} className="text-lg font-semibold">People &amp; teams</h2>
          <Input className="sm:max-w-xs" type="search" aria-label="Find members" placeholder="Filter by user ID or role…" value={memberSearch} onChange={event=>setMemberSearch(event.target.value)}/>
        </header>
        {owner && <WorkspaceTeams key={data.id+params.get('team')} directory={data} initialTeam={params.get('team')}/>}
        <ul className="divide-y text-sm">
          {[{id:'owner',userId:data.ownerId},...data.people].map(m=>{
            const role=m.id==='owner'?'Owner':'Member'
            const self=m.userId===userId
            if(!(m.userId+' '+role+(self?' You':'')).toLowerCase().includes(memberSearch.trim().toLowerCase())) return null
            return <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-primary"><UserRound className="size-4"/></span>
              <span className="min-w-28 flex-1 break-all">{self?'You':m.userId}</span>
              <span className="rounded-full bg-muted px-3 py-1 text-xs">{role}</span>
              {owner && !self && (remove === m.id ? <><Button variant="destructive" onClick={() => action.mutate(async () => {
                await api('/' + id + '/members/' + m.id, 'DELETE'); setRemove('')
              })}>Confirm removal</Button><Button variant="ghost" onClick={() => setRemove('')}>Cancel</Button></> : <Button size="sm" variant="ghost" onClick={() => setRemove(m.id)}>Remove member</Button>)}
            </li>
          })}
          <li className="hidden py-4 text-muted-foreground only:block">No matching members.</li>
        </ul>
        {owner && <form className="space-y-3 rounded-xl border p-4" onSubmit={e => {
          e.preventDefault(); setIssued(''); action.mutate(async () => {
            const result = await api<{ code: string }>('/' + id + '/invitations', 'POST', { email }); setIssued(result.code); setEmail('')
          })
        }}>
          <label className="grid gap-2">Invite by verified email<Input id="workspace-invite-email" type="email" required maxLength={320} value={email} onChange={e => setEmail(e.target.value)} /></label>
          <Button>Create private invitation</Button>
          {issued && <label className="grid gap-2">Share privately. The recipient can use this code in All workspaces within 48 hours.<Input readOnly value={issued} onFocus={e => e.target.select()} /></label>}
        </form>}
        {owner && data.invitations.map(inv => <div key={inv.digest} className="flex flex-wrap items-center gap-3"><span>{inv.email} · Pending</span>
          <Button variant="outline" onClick={() => action.mutate(async () => { await api('/' + id + '/invitations/' + inv.digest, 'DELETE'); setIssued('') })}>Revoke invitation</Button></div>)}
      </div>}
    </fieldset>
    {action.isPending && <p role="status">Saving…</p>}
    {action.isError && <p role="alert">{action.error.message}</p>}
  </section>
}
