import { ProjectWorkspace } from './project-workspace'
import { useAuth } from '@clerk/react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Directory, Organization } from '../../../shared/schemas/organizations'

export default function OrganizationsPage() {
  const { orgId } = useParams()
  return <Workspace key={orgId ?? 'personal'} id={orgId} />
}

function Workspace({ id }: { id?: string }) {
  const { userId, getToken } = useAuth()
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
  async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const token = await getToken()
    if (!token) throw new Error('Sign in to continue.')
    const res = await fetch('/api/v1/organizations' + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    if (!res.ok) {
      const err = await res.json().catch(() => null)
      throw new Error(err?.error?.message ?? 'Could not access this workspace.')
    }
    if (res.status === 204) return undefined as T
    return (await res.json()).data
  }
  const list = useQuery({ queryKey: [...scope, 'list'], queryFn: () => api<Organization[]>(''), retry: false, staleTime: 0, gcTime: 0, refetchInterval: 15000 })
  const dir = useQuery({ queryKey: [...scope, id], queryFn: () => api<Directory>('/' + id), enabled: !!id, retry: false, staleTime: 0, gcTime: 0, refetchInterval: 15000 })
  const action = useMutation({ mutationFn: (work: () => Promise<void>) => work(), onSettled: () => cache.invalidateQueries({ queryKey: scope }) })
  const data = dir.isSuccess ? dir.data : undefined
  const owner = !!data && data.ownerId === userId
  return <section className="mx-auto max-w-2xl space-y-6">
    <h1 className="text-2xl font-semibold">{data?.name ?? 'Organizations'}</h1>
    <nav aria-label="Switch workspace" className="flex flex-wrap gap-4 text-sm text-primary underline">
      <Link to="/dashboard">Personal dashboard</Link><Link to="/organizations">Manage organizations</Link>
      {list.isSuccess && list.data.map(org => <Link key={org.id} aria-current={id === org.id ? 'page' : undefined} to={'/organizations/' + org.id}>{org.name}</Link>)}
    </nav>
    {(list.isLoading || dir.isLoading) && <p role="status">Loading workspaces…</p>}
    {(list.isError || dir.isError) && <div role="alert">Workspace unavailable. <Button variant="outline" onClick={() => void cache.invalidateQueries({ queryKey: scope })}>Retry</Button></div>}
    <fieldset disabled={action.isPending} className="space-y-5">
      {!id && <>
        <form className="space-y-3 rounded-xl border p-4" onSubmit={e => {
          e.preventDefault(); action.mutate(async () => {
            const org = await api<Organization>('', 'POST', { id: requestId, name }); void navigate('/organizations/' + org.id)
          })
        }}>
          <label className="grid gap-2">Organization name<Input required minLength={2} maxLength={100} value={name} onChange={e => { setName(e.target.value); setRequestId(crypto.randomUUID()) }} /></label>
          <Button disabled={name.trim().length < 2}>Create organization</Button>
        </form>
        <form className="space-y-3 rounded-xl border p-4" onSubmit={e => {
          e.preventDefault(); action.mutate(async () => {
            const org = await api<Organization>('/redeem', 'POST', { code, confirm: !!preview })
            if (preview) { setCode(''); void navigate('/organizations/' + org.id) } else setPreview(org)
          })
        }}>
          <label className="grid gap-2">Private invitation code<Input value={code} autoComplete="off" onChange={e => { setCode(e.target.value.trim()); setPreview(null) }} /></label>
          {preview && <p>Join {preview.name} as a member?</p>}
          <Button disabled={!/^[a-f0-9]{64}$/.test(code)}>{preview ? 'Accept invitation' : 'Review invitation'}</Button>
        </form>
      </>}
      {data && <>
        {userId && <ProjectWorkspace directory={data} userId={userId} api={api}/>}
        <h2 className="text-lg font-semibold">People</h2>
        <p className="break-all text-sm">{data.ownerId} · Owner</p>
        {data.people.map(m => <div className="flex flex-wrap items-center gap-3" key={m.id}><span className="break-all">{m.userId} · Member</span>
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
      </>}
    </fieldset>
    {action.isPending && <p role="status">Saving…</p>}
    {action.isError && <p role="alert">{action.error.message}</p>}
  </section>
}
