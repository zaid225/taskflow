import { useState } from 'react'
import { useAuth } from '@clerk/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { TaskTextarea } from '@/features/tasks/components/task-fields'
import type { CommentInput, IssueComment } from '../../../shared/schemas/project-work'
import { useOrganizationApi } from './use-workspaces'

export function IssueThread({roster,path, onDirty}:{roster:Map<string,string>;path:string; onDirty:(dirty:boolean)=>void}) {
  const {userId} = useAuth()
  const api = useOrganizationApi()
  const cache = useQueryClient()
  const key = ['issue-comments',userId,path]
  const [body,setBody] = useState('')
  const [parent,setParent] = useState<string|null>(null)
  const [id,setId] = useState(()=>crypto.randomUUID())
  const query = useQuery({queryKey:key,queryFn:()=>api<IssueComment[]>(path),retry:false,gcTime:0,refetchInterval:15000})
  const send = useMutation({
    mutationFn:(input:CommentInput)=>api(path,'POST',input),
    onSuccess:async()=>{
      setBody('')
      setParent(null)
      setId(crypto.randomUUID())
      onDirty(false)
      await cache.invalidateQueries({queryKey:key})
    },
  })
  if(query.isPending) return <p role="status">Loading discussion…</p>
  if(query.isError) return <Button variant="outline" onClick={()=>void query.refetch()}>Retry discussion</Button>
  const replies = new Map<string,IssueComment[]>()
  for(const row of query.data) {
    if(!row.parent) continue
    const list = replies.get(row.parent)??[]
    list.push(row)
    replies.set(row.parent,list)
  }
  function message(row:IssueComment) {
    return <article key={row.id} className="space-y-1 rounded-lg bg-muted p-3">
      <header className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
        <strong className="wrap-anywhere">{row.author===userId?'You':row.author}</strong>
        <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString()}</time>
      </header>
      <p className="whitespace-pre-wrap wrap-anywhere">{row.body.split(/(@\[(?:owner|[a-f0-9-]{36})\])/g).map((text,i)=>{
        const name=roster.get(text.slice(2,-1))
        return i%2===1&&name?<strong className="text-primary" key={i}>@{name}</strong>:text
      })}</p>
      {!row.parent && <Button size="sm" variant="ghost" disabled={send.isPending} onClick={()=>{
        setParent(row.id)
        setId(crypto.randomUUID())
        document.getElementById('issue-message')?.focus()
      }}>Reply</Button>}
    </article>
  }
  return <section className="space-y-3 border-t pt-4">
    <h3 className="font-semibold">Discussion · {query.data.length}</h3>
    {query.data.filter(row=>!row.parent).map(row=><div key={row.id} className="space-y-2">
      {message(row)}
      <div className="ml-4 space-y-2 border-l pl-3">{replies.get(row.id)?.map(message)}</div>
    </div>)}
    <form className="grid gap-2" onSubmit={e=>{
      e.preventDefault()
      if(body.trim() && !send.isPending) send.mutate({body,parent,id})
    }}>
      {parent && <div className="flex items-center gap-2">
        <span className="truncate">Reply to {query.data.find(c=>c.id===parent)?.body}</span>
        <Button type="button" disabled={send.isPending} variant="ghost" onClick={()=>{setParent(null);setId(crypto.randomUUID())}}>Cancel reply</Button>
      </div>}
      <label htmlFor="issue-message">{parent?'Reply':'Comment'}</label>
      <select aria-label="Mention a project member" className="control-focus w-fit max-w-full rounded-md border bg-background p-2 text-sm"
        disabled={send.isPending} value="" onChange={e=>{
          if(!e.target.value)return
          setBody(body+'@['+e.target.value+'] ')
          setId(crypto.randomUUID())
          onDirty(true)
          document.getElementById('issue-message')?.focus()
        }}>
        <option value="">@ Mention a member</option>
        {[...roster].map(([member,name])=><option key={member} value={member} disabled={body.length+member.length+4>1500}>{name}</option>)}
      </select>
      <TaskTextarea id="issue-message"  placeholder="Share an update or ask a question…" value={body} maxLength={1500}
        disabled={send.isPending} onChange={e=>{setBody(e.target.value);onDirty(!!e.target.value);setId(crypto.randomUUID())}}/>
      <Button disabled={!body.trim() || send.isPending}>{send.isPending?'Posting…':parent?'Post reply':'Post comment'}</Button>
      {send.isError && <p role="alert">{send.error.message}</p>}
    </form>
  </section>
}
