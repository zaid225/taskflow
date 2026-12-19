import { WorkspaceTeams } from './workspace-teams'
import { Documents } from './documents'
import { TeamPreview } from './team-spaces'
import { WorkspaceRules } from './workspace-rules'
import { UserRound } from 'lucide-react'
import { WorkspaceOverview } from './workspace-overview'
import { AnnualPlan } from './annual-plan'
import { SettingsPanel, WorkspaceLogo } from './workspace-settings'
import { useOrganizationApi, useWorkspaces } from './use-workspaces'
import { ProjectWorkspace } from './project-workspace'
import { useAuth } from '@clerk/react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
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
  const overview = params.get('view') === 'work'
  const docs=params.get('view')==='documents'
  const rules=params.get('view')==='rules'
  const billing = params.get('view') === 'billing'
  const settings = params.get('view') === 'settings'
  const people = params.get('view') === 'people'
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
  useEffect(() => {
    if (!data || !userId) return
    try { sessionStorage.setItem('taskflow:workspace:v1:' + userId, data.id) }
    catch { /* Storage is optional. */ }
  }, [data, userId])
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
  const managing=!!data&&(settings||rules||billing||people)
  const owner = !!data && data.ownerId === userId
  return <section className={managing?'grid min-w-0 items-start gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]':'min-w-0 space-y-4'}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <Link to="/organizations" className="text-xs text-muted-foreground hover:underline">{id ? 'Organizations /' : 'Workspace settings'}</Link>
        <h1 className="flex items-center gap-3 break-words text-2xl font-semibold tracking-tight">{data && <WorkspaceLogo name={data.name} path={'/'+data.id}/>}{data?.name ?? 'Organizations'}</h1>
      </div>
      {data && <nav aria-label="Organization sections" className={(managing?'lg:flex-col lg:w-full lg:[&_a]:justify-start lg:border-r lg:pr-4':'workspace-tabs')+' flex max-w-full gap-1 overflow-x-auto pb-1'}>
        <Button asChild variant={people || settings || overview || billing || docs || rules ? 'ghost' : 'outline'} size="sm"><Link to={'/organizations/'+id+(params.has('project')?'?project='+params.get('project'):'')}>Projects</Link></Button>
        <Button asChild variant={overview?'outline':'ghost'} size="sm"><Link to="?view=work">My work</Link></Button>
        <Button asChild variant={people ? 'outline' : 'ghost'} size="sm"><Link to={{search:'?'+new URLSearchParams({...Object.fromEntries(params),view:'people'})}}>People ({data.people.length+1})</Link></Button>
        <Button asChild variant={settings ? 'outline' : 'ghost'} size="sm"><Link to={{search:'?'+new URLSearchParams({...Object.fromEntries(params),view:'settings'})}}>Organization settings</Link></Button>
        <Button asChild variant={docs?'outline':'ghost'} size="sm"><Link to="?view=documents">Documents</Link></Button>
        {owner && <Button asChild variant={rules?'outline':'ghost'} size="sm"><Link to="?view=rules">Workflow rules</Link></Button>}
        {owner && <Button asChild variant={billing?'outline':'ghost'} size="sm"><Link to="?view=billing">Billing</Link></Button>}
      </nav>}
    </header>
    {!id && list.isSuccess && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {list.data.map(org => <Link className="rounded-xl border bg-card p-4 shadow-sm hover:border-primary" key={org.id} to={'/organizations/'+org.id}>
        <strong className="block truncate">{org.name}</strong><span className="text-sm text-muted-foreground">{org.ownerId===userId?'Owner':'Member'} · Open projects →</span>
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
      {data && docs && userId && <Documents key={userId+data.id+params.get('doc')} initial={params.get('doc')??undefined} org={data.id} userId={userId}/>}
      {data && rules && owner && userId && <WorkspaceRules key={userId+data.id} org={data.id} userId={userId}/>}
      {data && rules && !owner && <p role="alert">Only the workspace owner can manage rules.</p>}
      {data && billing && !owner && <p role="alert">Only the organization owner can manage billing.</p>}
      {data && (settings || billing) && owner && userId && <AnnualPlan key={userId+data.id} org={data.id} userId={userId}/>}
      {data && overview && userId && <WorkspaceOverview key={userId+data.id} directory={data} userId={userId}/>}
      {data && userId && !params.has("view") && params.get("preview") && <TeamPreview org={data.id} user={userId} id={params.get("preview")!}/>}
      {data && !params.get("preview") && !people && !settings && !billing && !docs && !rules && !overview && userId && <ProjectWorkspace directory={data} userId={userId} api={api}/>}
      {data && people && <div className="space-y-4 rounded-xl border bg-card p-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          {owner && <WorkspaceTeams key={data.id+params.get('team')} directory={data} initialTeam={params.get('team')}/>}
          <h2 className="text-lg font-semibold">People</h2>
          <Input className="sm:max-w-xs" type="search" aria-label="Find members" placeholder="Filter by user ID or role…" value={memberSearch} onChange={event=>setMemberSearch(event.target.value)}/>
        </header>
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
          <label className="grid gap-2">Invite by verified email<Input type="email" required maxLength={320} value={email} onChange={e => setEmail(e.target.value)} /></label>
          <Button>Create private invitation</Button>
          {issued && <label className="grid gap-2">Share privately. Paste this code in Organizations within 48 hours.<Input readOnly value={issued} onFocus={e => e.target.select()} /></label>}
        </form>}
        {owner && data.invitations.map(inv => <div key={inv.digest} className="flex flex-wrap items-center gap-3"><span>{inv.email} · Pending</span>
          <Button variant="outline" onClick={() => action.mutate(async () => { await api('/' + id + '/invitations/' + inv.digest, 'DELETE'); setIssued('') })}>Revoke invitation</Button></div>)}
      </div>}
    </fieldset>
    {action.isPending && <p role="status">Saving…</p>}
    {action.isError && <p role="alert">{action.error.message}</p>}
  </section>
}
