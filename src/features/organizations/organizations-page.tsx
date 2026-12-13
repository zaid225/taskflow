import { useOrganizationApi, useWorkspaces } from './use-workspaces'
import { ProjectWorkspace } from './project-workspace'
import { useAuth } from '@clerk/react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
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
  const owner = !!data && data.ownerId === userId
  return <section className="mx-auto max-w-6xl space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <Link to="/organizations" className="text-sm text-muted-foreground hover:underline">{id ? 'Organizations /' : 'Workspace settings'}</Link>
        <h1 className="break-words text-2xl font-semibold tracking-tight">{data?.name ?? 'Organizations'}</h1>
      </div>
      {data && <nav aria-label="Organization sections" className="flex gap-1 rounded-lg bg-muted p-1">
        <Button asChild variant={people ? 'ghost' : 'outline'} size="sm"><Link to={'/organizations/'+id+(params.has('project')?'?project='+params.get('project'):'')}>Projects</Link></Button>
        <Button asChild variant={people ? 'outline' : 'ghost'} size="sm"><Link to={{search:'?'+new URLSearchParams({...Object.fromEntries(params),view:'people'})}}>People ({data.people.length+1})</Link></Button>
      </nav>}
    </header>
    {!id && list.isSuccess && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {list.data.map(org => <Link className="rounded-xl border bg-card p-4 shadow-sm hover:border-primary" key={org.id} to={'/organizations/'+org.id}>
        <strong className="block truncate">{org.name}</strong><span className="text-sm text-muted-foreground">{org.ownerId===userId?'Owner':'Member'} · Open projects →</span>
      </Link>)}
    </div>}
    {(list.isLoading || dir.isLoading) && <p role="status">Loading workspaces…</p>}
    {(list.isError || dir.isError) && <div role="alert">Workspace unavailable. <Button variant="outline" onClick={() => void cache.invalidateQueries({ queryKey: scope })}>Retry</Button></div>}
    <fieldset disabled={action.isPending} className="space-y-5">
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
      {data && !people && userId && <ProjectWorkspace directory={data} userId={userId} api={api}/>}
      {data && people && <div className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="text-lg font-semibold">People</h2>
        <p className="break-all text-sm">{owner ? 'You' : data.ownerId} · Owner</p>
        {data.people.map(m => <div className="flex flex-wrap items-center gap-3" key={m.id}><span className="break-all">{m.userId === userId ? 'You' : m.userId} · Member</span>
          {owner && (remove === m.id ? <><Button variant="destructive" onClick={() => action.mutate(async () => {
            await api('/' + id + '/members/' + m.id, 'DELETE'); setRemove('')
          })}>Confirm removal</Button><Button variant="ghost" onClick={() => setRemove('')}>Cancel</Button></> : <Button variant="outline" onClick={() => setRemove(m.id)}>Remove member</Button>)}</div>)}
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
