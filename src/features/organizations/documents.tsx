import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskTextarea } from '@/features/tasks/components/task-fields'
import { documentInput, type DocumentInput, type DocumentSummary } from '../../../shared/schemas/workspace-tools'
import { useOrganizationApi } from './use-workspaces'

export function Documents({org,userId}:{org:string;userId:string}) {
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const path='/'+org+'/documents'
  const key=['documents',userId,org]
  const [search,filter]=useState('')
  const [selected,select]=useState('')
  const [draft,edit]=useState<DocumentInput>()
  const list=useQuery({queryKey:key,queryFn:()=>api<DocumentSummary[]>(path),refetchInterval:30000,gcTime:0})
  const doc=useQuery({queryKey:[...key,selected],queryFn:()=>api<DocumentInput>(path+'/'+selected),
    enabled:!!selected,refetchInterval:15000,gcTime:0,retry:false})
  const save=useMutation({
    mutationFn:(input:DocumentInput)=>api<DocumentInput>(path,'PUT',input),
    onSuccess:saved=>{
      cache.setQueryData([...key,saved.id],saved)
      select(saved.id)
      edit(undefined)
      void cache.invalidateQueries({queryKey:key})
      toast.success('Document saved')
    },
  })
  function open(id:string) {
    if(draft && !window.confirm('Discard unsaved document changes?')) return
    save.reset()
    edit(id?undefined:{id:crypto.randomUUID(),title:'',body:'',revision:0})
    select(id)
  }
  if(list.isPending) return <p role="status">Loading documents…</p>
  if(list.isError) return <Button onClick={()=>void list.refetch()}>Retry documents</Button>
  const rows=list.data.filter(d=>d.title.toLowerCase().includes(search.toLowerCase()))
  const valid=documentInput.safeParse(draft)
  const stale=draft && selected && doc.data && doc.data.revision!==draft.revision
  return <section className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Documents</h2>
        <p className="text-sm text-muted-foreground">Everyone in this organization can read and edit these notes.</p></div>
      <Button disabled={save.isPending} onClick={()=>open('')}><Plus/>New document</Button>
    </header>
    <div className="grid overflow-hidden rounded-xl border bg-card lg:min-h-96 lg:grid-cols-[16rem_1fr]">
      <aside className="space-y-2 border-b p-3 lg:border-r lg:border-b-0">
        <Input type="search" aria-label="Find documents" placeholder="Search titles…" value={search} onChange={e=>filter(e.target.value)}/>
        <div className="max-h-44 overflow-auto lg:max-h-[60vh]">
          {!rows.length && <p className="p-2 text-sm text-muted-foreground">{search?'No matching titles':'No documents yet'}</p>}
          {rows.map(row=><button key={row.id} disabled={save.isPending} aria-pressed={row.id===selected} onClick={()=>open(row.id)}
            className="control-focus flex w-full items-center gap-2 rounded-lg p-2 text-left text-sm hover:bg-muted aria-pressed:bg-secondary">
            <FileText className="size-4 shrink-0"/><span className="truncate">{row.title}
              <small className="block text-muted-foreground">{new Date(row.updatedAt).toLocaleDateString()}</small></span>
          </button>)}
        </div>
      </aside>
      <article className="min-w-0 space-y-4 p-5 sm:p-8">
        {draft ? <form className="grid gap-4" onSubmit={e=>{
          e.preventDefault()
          if(valid.success && !save.isPending && !stale) save.mutate(valid.data)
        }}>
          <label>Title<Input required minLength={2} maxLength={120} placeholder="Project brief" value={draft.title}
            disabled={save.isPending} onChange={e=>edit({...draft,title:e.target.value})}/></label>
          <label>Content<TaskTextarea rows={14} maxLength={8000} placeholder="Write a decision, a guide or meeting notes…"
            disabled={save.isPending} value={draft.body} onChange={e=>edit({...draft,body:e.target.value})}/></label>
          {stale ? <p role="alert">A newer version exists. Copy your changes before closing.</p> :
            save.isError && <p role="alert">{save.error.message}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!!stale || !valid.success || save.isPending}>{save.isPending?'Saving…':'Save document'}</Button>
            <Button type="button" variant="ghost" disabled={save.isPending} onClick={()=>{
              if(window.confirm('Discard unsaved document changes?')) {edit(undefined);if(selected) void doc.refetch()}
            }}>Cancel</Button>
          </div>
        </form> : !selected ? <p className="py-16 text-center text-muted-foreground">Choose a document or start a new one.</p> :
          doc.isError ? <Button onClick={()=>void doc.refetch()}>Retry document</Button> :
          doc.isPending ? <p role="status">Loading document…</p> : <>
            <Button variant="outline" onClick={()=>{
              save.reset()
              const {id,title,body,revision}=doc.data
              edit({id,title,body,revision})
            }}>Edit document</Button>
            <h2 className="text-2xl font-semibold wrap-anywhere">{doc.data.title}</h2>
            <p className="leading-7 whitespace-pre-wrap wrap-anywhere">{doc.data.body}</p>
          </>}
      </article>
    </div>
  </section>
}
