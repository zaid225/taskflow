import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskTextarea } from '@/features/tasks/components/task-fields'
import { TaskError, TaskLoading } from '@/features/tasks/components/task-feedback'
import type { Discussion, DiscussionAction } from '../../../shared/schemas/discussion'
import { ProjectSection, type SendAction } from './project-section'
import { useDiscussion } from './use-discussion'

async function copyLink(id: string, comment?: string) {
  const url = new URL('/discussion/' + id, window.location.origin)
  if (comment) url.hash = 'comment-' + comment
  try { await navigator.clipboard.writeText(url.href); toast.success('Discussion link copied') }
  catch { toast.error('Unable to copy this link.') }
}

function Composer({ parentId, send, busy }: { parentId: string | null; send: SendAction; busy: boolean }) {
  const [body, setBody] = useState('')
  const requestId = useRef<string | null>(null)
  const label = parentId ? 'Reply to thread' : 'New comment'
  return <form className="space-y-2" onSubmit={async e => {
    e.preventDefault()
    requestId.current ??= crypto.randomUUID()
    if (await send({ type: 'post', id: requestId.current, body: body.trim(), parentId })) {
      setBody('')
      requestId.current = null
    }
  }}>
    <label className="grid gap-2 text-sm font-medium">{label}<TaskTextarea disabled={busy} value={body} required maxLength={4000}
      placeholder={parentId ? 'Write a reply…' : 'Start a discussion…'} onChange={e => { setBody(e.target.value); requestId.current = null }} /></label>
    <Button size="sm" disabled={busy || !body.trim()}>{parentId ? 'Send reply' : 'Post comment'}</Button>
  </form>
}

function Comment({ row, id, owner, me, busy, send, linkedInProject }: {
  row: Discussion['comments'][number]; id: string; owner: boolean; me: string; busy: boolean; send: SendAction; linkedInProject: boolean
}) {
  const [title, setTitle] = useState<string | null>(null)
  return <article id={'comment-' + row.id} tabIndex={-1} className="space-y-2 rounded-lg p-2 target:ring-2 target:ring-ring">
    <header className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <strong className="break-all text-foreground">{row.authorId === me ? 'You' : row.authorId}</strong>
      <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString()}</time>{row.resolvedAt && ' · Resolved'}
    </header>
    <p className="whitespace-pre-wrap wrap-break-word text-sm">{row.body}</p>
    <div className="flex flex-wrap items-center gap-1">
      <Button size="sm" variant="ghost" onClick={() => void copyLink(id, row.id)}>Copy link</Button>
      {owner && !row.parentId && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send({ type: 'resolve', id: row.id, resolved: !row.resolvedAt })}>{row.resolvedAt ? 'Reopen thread' : 'Resolve thread'}</Button>}
      {row.linkedTaskId && (owner || linkedInProject) ? <Link className="text-sm text-primary underline" to={(owner ? '/tasks/' : '/discussion/') + row.linkedTaskId}>Open follow-up ticket</Link>
        : owner && <Button size="sm" variant="ghost" onClick={() => setTitle(row.body.slice(0, 160))}>Create follow-up task</Button>}
    </div>
    {owner && title !== null && !row.linkedTaskId && <form className="space-y-2" onSubmit={async e => {
      e.preventDefault()
      if (await send({ type: 'follow-up', id: row.id, title: title.trim() })) setTitle(null)
    }}>
      <label className="grid gap-1 text-sm">Follow-up title<Input maxLength={160} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <Button size="sm" disabled={busy || title.trim().length < 3}>Create task</Button>
      <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => setTitle(null)}>Cancel</Button>
    </form>}
  </article>
}

export default function DiscussionPanel({ id }: { id: string }) {
  const { query, mutation, userId } = useDiscussion(id)
  const lock = useRef(false)
  const available = query.isSuccess
  useEffect(() => {
    if (available) document.getElementById(window.location.hash.slice(1))?.focus()
  }, [available, id])
  if (query.isError) return <TaskError error={query.error} retry={() => void query.refetch()} />
  if (!query.data || !userId) return <TaskLoading label="Loading discussion" />
  const data = query.data
  const send = async (action: DiscussionAction) => {
    if (lock.current) return false
    lock.current = true
    try { await mutation.mutateAsync(action); return true } catch { return false } finally { lock.current = false }
  }
  const replies = new Map<string, Discussion['comments']>()
  for (const row of data.comments) {
    if (!row.parentId) continue
    const group = replies.get(row.parentId) ?? []
    group.push(row)
    replies.set(row.parentId, group)
  }
  const renderComment = (row: Discussion['comments'][number]) => <Comment key={row.id} row={row} id={id} owner={data.isOwner}
    me={userId} send={send} busy={mutation.isPending} linkedInProject={Boolean(data.project?.tickets.some(ticket => ticket.id === row.linkedTaskId))} />
  return <section className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold wrap-break-word">{data.title}</h2>
      <Button size="sm" variant="outline" onClick={() => void copyLink(id)}>Copy discussion link</Button></div>
    <ProjectSection data={data} send={send} busy={mutation.isPending} />
    <Composer parentId={null} send={send} busy={mutation.isPending} />
    {!data.comments.length && <p className="text-sm text-muted-foreground">No comments yet.</p>}
    {data.comments.filter(row => !row.parentId).map(root => <section key={root.id} className="space-y-2 rounded-xl border bg-card p-3">
      {renderComment(root)}
      <div className="ml-3 space-y-2 border-l pl-3">{replies.get(root.id)?.map(renderComment)}
        {!root.resolvedAt && <details><summary className="cursor-pointer text-sm font-medium">Reply</summary>
          <Composer parentId={root.id} send={send} busy={mutation.isPending} /></details>}</div>
    </section>)}
  </section>
}
