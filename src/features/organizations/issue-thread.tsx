import { usePrivateImageUpload } from './use-private-image-upload'
import { useId, useState } from 'react'
import { useAuth } from '@clerk/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { DescriptionPreview, FormattedEditor } from './issue-description'
import { commentReactionKinds, type CommentInput, type CommentReaction, type IssueComment } from '../../../shared/schemas/project-work'
import { useOrganizationApi } from './use-workspaces'

const reactionLabels={like:{emoji:'👍',label:'Like'},celebrate:{emoji:'🎉',label:'Celebrate'},eyes:{emoji:'👀',label:'Eyes'}}

export function IssueThread({roster,path,onDirty,imagesPath,onUploading}:{roster:Map<string,string>;path:string;onDirty:(dirty:boolean)=>void;imagesPath?:string;onUploading?:(busy:boolean)=>void}) {
  const {userId} = useAuth()
  const api = useOrganizationApi()
  const cache = useQueryClient()
  const key = ['issue-comments',userId,path]
  const endpoint=imagesPath?'/api/v1/organizations'+imagesPath:undefined
  const upload=usePrivateImageUpload(endpoint)
  const [uploading,setUploading]=useState(false)
  const [body,setBody] = useState('')
  const fieldId=useId()
  const [sent,setSent]=useState(0)
  const [parent,setParent] = useState<string|null>(null)
  const [id,setId] = useState(()=>crypto.randomUUID())
  const query = useQuery({queryKey:key,queryFn:()=>api<IssueComment[]>(path),retry:false,gcTime:0,refetchInterval:15000})
  const send = useMutation({
    mutationFn:(input:CommentInput)=>api(path,'POST',input),
    onSuccess:async()=>{
      setBody('')
      setSent(value=>value+1)
      setParent(null)
      setId(crypto.randomUUID())
      onDirty(false)
      await cache.invalidateQueries({queryKey:key})
    },
  })
  const react=useMutation({
    mutationFn:({comment,...input}:CommentReaction & {comment:string})=>api(path+'/'+comment+'/reaction','PUT',input),
    onSuccess:()=>cache.invalidateQueries({queryKey:key}),
  })
  const busy=send.isPending||uploading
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
      <DescriptionPreview text={row.body} path={endpoint} mentions={roster} compact/>
      {row.reactions&&<div className="flex flex-wrap gap-1" role="group" aria-label="Comment reactions">
        {commentReactionKinds.map(kind=>{
          const current=row.reactions?.find(r=>r.reaction===kind)
          const {emoji,label}=reactionLabels[kind]
          return <Button type="button" key={kind} size="sm" variant={current?.selected?'secondary':'ghost'}
            aria-pressed={!!current?.selected} aria-label={label+' reaction, '+(current?.count??0)}
            disabled={react.isPending}
            onClick={()=>react.mutate({comment:row.id,reaction:kind,selected:!current?.selected})}>
            <span aria-hidden="true">{emoji}</span>{current?.count??0}
          </Button>
        })}
      </div>}
      {!row.parent && <Button size="sm" variant="ghost" disabled={busy} onClick={()=>{
        setParent(row.id)
        setId(crypto.randomUUID())
        document.getElementById(fieldId)?.focus()
      }}>Reply</Button>}
    </article>
  }
  return <section className="space-y-3 border-t pt-4">
    <h3 className="font-semibold">Discussion · {query.data.length}</h3>
    {query.data.filter(row=>!row.parent).map(row=><div key={row.id} className="space-y-2">
      {message(row)}
      <div className="ml-4 space-y-2 border-l pl-3">{replies.get(row.id)?.map(message)}</div>
    </div>)}
    {react.isError&&<p role="alert">{react.error.message}</p>}
    <form className="grid gap-2" onSubmit={e=>{
      e.preventDefault()
      if(body.trim() && !busy) send.mutate({body,parent,id})
    }}>
      {parent && <div className="flex items-center gap-2">
        <span className="truncate">Reply to {query.data.find(c=>c.id===parent)?.body}</span>
        <Button type="button" disabled={busy} variant="ghost" onClick={()=>{setParent(null);setId(crypto.randomUUID())}}>Cancel reply</Button>
      </div>}
      <select aria-label="Mention a project member" className="control-focus w-fit max-w-full rounded-md border bg-background p-2 text-sm"
        disabled={busy} value="" onChange={e=>{
          if(!e.target.value)return
          setBody(body+'@['+e.target.value+'] ')
          setId(crypto.randomUUID())
          onDirty(true)
          document.getElementById(fieldId)?.focus()
        }}>
        <option value="">@ Mention a member</option>
        {[...roster].map(([member,name])=><option key={member} value={member} disabled={body.length+member.length+4>1500}>{name}</option>)}
      </select>
      <FormattedEditor key={sent} fieldId={fieldId} label={parent?'Reply':'Comment'} compact mentions={roster}
        placeholder="Share an update or ask a question…" value={body} limit={1500} busy={busy}
        endpoint={endpoint} upload={endpoint?upload:undefined}
        onUploading={active=>{setUploading(active);onUploading?.(active)}}
        change={value=>{setBody(value);onDirty(!!value);setId(crypto.randomUUID())}}/>
      <Button disabled={!body.trim() || busy}>{send.isPending?'Posting…':parent?'Post reply':'Post comment'}</Button>
      {send.isError && <p role="alert">{send.error.message}</p>}
    </form>
  </section>
}
