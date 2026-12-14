import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { memberId, type Discussion, type DiscussionAction } from '../../../shared/schemas/discussion'

export type SendAction = (action: DiscussionAction) => Promise<boolean>
export function ProjectSection({ data, send, busy }: { data: Discussion; send: SendAction; busy: boolean }) {
  const [preview, setPreview] = useState(false)
  const [name, setName] = useState(data.title)
  const [selected, setSelected] = useState<Discussion['subtasks']>([])
  const [member, setMember] = useState('')
  const project = data.project
  if (project) return <section className="space-y-3 rounded-xl border bg-card p-4">
    <h3 className="font-semibold">{project.name}</h3>
    <ul className="space-y-1">{project.tickets.map(ticket =>
      <li key={ticket.id}><Link className="text-primary underline" to={'/discussion/' + ticket.id}>{ticket.title}</Link></li>)}</ul>
    {data.isOwner && <details><summary className="cursor-pointer font-medium">Project access · {project.members.length} members</summary>
      <p className="my-2 text-sm text-muted-foreground">Members can read and discuss every ticket in this project. Only you can edit tasks.</p>
      <ul>{project.members.map(id => <li className="flex flex-wrap items-center gap-2" key={id}><span className="break-all text-sm">{id}</span>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send({ type: 'membership', memberId: id, grant: false })}>Remove access</Button></li>)}</ul>
      <form className="mt-3 space-y-2" onSubmit={async e => {
        e.preventDefault()
        if (await send({ type: 'membership', memberId: member.trim(), grant: true })) setMember('')
      }}>
        <label className="grid gap-1 text-sm">Member’s TaskFlow account ID<Input value={member} placeholder="user_…" onChange={e => setMember(e.target.value)} /></label>
        <Button disabled={busy || !memberId.safeParse(member.trim()).success}>Grant project access</Button>
      </form>
    </details>}
  </section>
  if (!data.isOwner) return null
  if (!preview) return <Button variant="outline" onClick={() => { setName(data.title); setSelected([]); setPreview(true) }}>Create project from ticket</Button>
  return <form className="space-y-3 rounded-xl border p-4" onSubmit={async e => {
    e.preventDefault()
    if (await send({ type: 'project', name: name.trim(), promotions: selected })) setPreview(false)
  }}>
    <h3 className="font-semibold">Review project</h3>
    <label className="grid gap-1 text-sm">Project name<Input required minLength={3} maxLength={160} value={name} onChange={e => setName(e.target.value)} /></label>
    <p className="text-sm text-muted-foreground">Only you have access initially. This ticket keeps its link and discussion.</p>
    {data.subtasks.length > 0 && <fieldset><legend className="mb-1 text-sm">Promote selected subtasks to project tickets</legend>
      {data.subtasks.map(row => <label key={row.id} className="flex items-start gap-2 py-1 text-sm">
        <input type="checkbox" checked={selected.some(s => s.id === row.id)} onChange={e => setSelected(e.target.checked ? [...selected, row] : selected.filter(s => s.id !== row.id))} />
        {row.title}{row.completed && ' (completed)'}</label>)}</fieldset>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy || name.trim().length < 3 || selected.length > 50}>Create project · {1 + selected.length} tickets</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => setPreview(false)}>Cancel</Button></div>
  </form>
}
