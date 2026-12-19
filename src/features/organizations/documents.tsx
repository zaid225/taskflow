import { mergeDocument } from './document-merge'
import { DescriptionPreview, FormattedEditor } from './issue-description'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { documentInput, type DocumentInput, type DocumentSummary } from '../../../shared/schemas/workspace-tools'
import { useOrganizationApi } from './use-workspaces'

function editable({id,title,body,revision}:DocumentInput){
  return {id,title,body,revision}
}

export function Documents({org,userId,initial}:{org:string;userId:string;initial?:string}) {
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const path='/'+org+'/documents'
  const key=['documents',userId,org]
  const [search,filter]=useState('')
  const [selected,select]=useState(initial && documentInput.shape.id.safeParse(initial).success?initial:'')
  const [base,setBase]=useState<DocumentInput>()
  const [draft,edit]=useState<DocumentInput>()
  const [coedit,share]=useState(false)
  const list=useQuery({queryKey:key,queryFn:()=>api<DocumentSummary[]>(path),refetchInterval:30000,gcTime:0})
  const doc=useQuery({queryKey:[...key,selected],queryFn:()=>api<DocumentInput>(path+'/'+selected),
    enabled:!!selected,refetchInterval:coedit?4000:15000,gcTime:0,retry:false})
  const [versions,show]=useState(false)
  const history=useQuery({queryKey:[...key,selected,'history'],
    queryFn:()=>api<(DocumentInput & {savedAt:string})[]|null>(path+'/'+selected+'/history'),
    enabled:versions && doc.isSuccess,gcTime:0,retry:false})
  const save=useMutation({
    mutationFn:(input:DocumentInput)=>api<DocumentInput>(path,'PUT',input),
    onError:()=>{if(selected) void doc.refetch()},
    onSuccess:async saved=>{
      await cache.cancelQueries({queryKey:[...key,saved.id],exact:true})
      cache.setQueryData([...key,saved.id],saved)
      select(saved.id)
      if(coedit){setBase(saved);edit(editable(saved))}
      else edit(undefined)
      void cache.invalidateQueries({queryKey:key})
      void cache.invalidateQueries({queryKey:['workspace-content',userId,org]})
      if(!coedit)toast.success('Document saved')
    },
  })
  function open(id:string) {
    if(draft && !window.confirm('Discard unsaved document changes?')) return
    save.reset()
    share(false)
    show(false)
    edit(id?undefined:{id:crypto.randomUUID(),title:'',body:'',revision:0})
    select(id)
  }
  const dirty=draft?.body!==base?.body||draft?.title!==base?.title
  const remote=doc.isSuccess?doc.data:undefined
  const {mutate,isPending,isError}=save
  useEffect(()=>{
    if(!coedit||!draft||!remote||isPending||isError)return
    if(!dirty && remote.revision>draft.revision){
      const timer=setTimeout(()=>{setBase(remote);edit(editable(remote))},0)
      return ()=>clearTimeout(timer)
    }
    if(!dirty||remote.revision!==draft.revision)return
    const parsed=documentInput.safeParse(draft)
    if(!parsed.success)return
    const timer=setTimeout(()=>mutate(parsed.data),2500)
    return ()=>clearTimeout(timer)
  },[coedit,draft,remote,dirty,isPending,isError,mutate])
  if(list.isPending) return <p role="status">Loading documents…</p>
  if(list.isError) return <Button onClick={()=>void list.refetch()}>Retry documents</Button>
  const rows=list.data.filter(d=>d.title.toLowerCase().includes(search.toLowerCase()))
  const valid=documentInput.safeParse(draft)
  const stale=draft && selected && doc.data && doc.data.revision!==draft.revision
  const merged=base&&draft&&doc.isSuccess&&stale?mergeDocument(base,draft,doc.data):undefined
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
          if(valid.success && !save.isPending && !stale && (!selected || doc.isSuccess)) save.mutate(valid.data)
        }}>
          {selected&&<label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={coedit} disabled={save.isPending}
              onChange={e=>share(e.target.checked)}/>
            Co-edit · publish after 2.5 seconds idle and check for changes every 4 seconds
          </label>}
          {coedit&&<p role="status">{save.isPending?'Publishing…':stale||save.isError||!remote?'Publishing paused. Review changes or retry.':dirty?'Unpublished edits':'Up to date · v'+draft.revision}</p>}
          <label>Title<Input required minLength={2} maxLength={120} placeholder="Project brief" value={draft.title}
            disabled={save.isPending} onChange={e=>edit({...draft,title:e.target.value})}/></label>
          <FormattedEditor label="Content" limit={8000} placeholder="Write your notes or type / for formatting…"
            busy={save.isPending} value={draft.body} change={body=>edit({...draft,body})}/>
          <p className="text-xs text-muted-foreground">{draft.body.length} / 8000 characters · {draft.revision?'Editing v'+draft.revision:'New document'}</p>
          {stale && doc.isSuccess ? <section className="space-y-3 rounded-lg border bg-muted/40 p-3">
            <p role="alert">Another editor saved v{doc.data.revision}. Your changes are still above.</p>
            <details>
              <summary className="control-focus cursor-pointer font-medium wrap-anywhere">Compare with latest · {doc.data.title}</summary>
              <DescriptionPreview text={doc.data.body}/>
            </details>
            {merged ? <details>
              <summary className="control-focus cursor-pointer font-medium">Preview combined edits</summary>
              <h3 className="font-semibold wrap-anywhere">{merged.title}</h3>
              <DescriptionPreview text={merged.body}/>
              <Button type="button" disabled={save.isPending} onClick={()=>{
                save.reset()
                setBase(doc.data)
                edit(merged)
              }}>Combine in draft</Button>
            </details>:<p>These versions need manual review. Check for overlapping edits or a combined text limit.</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={save.isPending} onClick={()=>{
                save.reset()
                share(false)
                edit({...draft,id:crypto.randomUUID(),revision:0})
                select('')
                show(false)
              }}>Keep my edits as a new draft</Button>
              <Button type="button" variant="outline" disabled={save.isPending} onClick={()=>{
                if(!window.confirm('Keep your text and use v'+doc.data.revision+' as the base? Saving will replace that version.'))return
                save.reset()
                setBase(doc.data)
                edit({...draft,revision:doc.data.revision})
              }}>Use latest revision as base</Button>
            </div>
          </section> : save.isError && <p role="alert">{save.error.message}</p>}
          {selected && doc.isError && <Button type="button" variant="outline" onClick={()=>void doc.refetch()}>Retry loading current revision</Button>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={(coedit&&!dirty) || !!stale || (!!selected && !doc.isSuccess) || !valid.success || save.isPending}>{save.isPending?'Saving…':'Save document'}</Button>
            <Button type="button" variant="ghost" disabled={save.isPending} onClick={()=>{
              if(!dirty&&selected||window.confirm('Discard unsaved document changes?')) {share(false);edit(undefined);if(selected) void doc.refetch()}
            }}>{coedit?'Stop editing':'Cancel'}</Button>
          </div>
        </form> : !selected ? <p className="py-16 text-center text-muted-foreground">Choose a document or start a new one.</p> :
          doc.isError ? <Button onClick={()=>void doc.refetch()}>Retry document</Button> :
          doc.isPending ? <p role="status">Loading document…</p> : <>
            <Button variant="outline" onClick={()=>{
              save.reset()
              const {id,title,body,revision}=doc.data
              setBase(doc.data)
              edit({id,title,body,revision})
            }}>Edit document</Button>
            <h2 className="text-2xl font-semibold wrap-anywhere">{doc.data.title}</h2>
            <DescriptionPreview text={doc.data.body}/>
            <Button variant="ghost" aria-expanded={versions} onClick={()=>show(!versions)}>Version history</Button>
            {versions && (history.isError?<Button onClick={()=>void history.refetch()}>Retry history</Button>:
              history.isPending?<p role="status">Loading history…</p>:
              !history.data?<p>Version history is disabled.</p>:!history.data.length?<p>No previous versions saved.</p>:
              history.data.map(row=><details key={row.revision}>
                <summary className="control-focus cursor-pointer wrap-anywhere">v{row.revision} · {row.title} · {new Date(row.savedAt).toLocaleString()}</summary>
                <DescriptionPreview text={row.body}/>
                <Button variant="outline" onClick={()=>{
                  save.reset()
                  setBase(doc.data)
                  edit({id:selected,title:row.title,body:row.body,revision:doc.data.revision})
                }}>Restore into draft</Button>
              </details>))}
          </>}
      </article>
    </div>
  </section>
}
