import { readDeviceDraft, removeDeviceDraft, saveDeviceDraft } from './document-drafts'
import { DocumentPresence } from './document-presence'
import { mergeDocument } from './document-merge'
import { DescriptionPreview, FormattedEditor } from './issue-description'
import { InboxContext } from './use-inbox'
import { useContext, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { documentInput, type DocumentInput, type DocumentSummary } from '../../../shared/schemas/workspace-tools'
import { useOrganizationApi, WorkspaceApiError } from './use-workspaces'

function editable({id,title,body,revision}:DocumentInput){
  return {id,title,body,revision}
}

export function Documents({org,userId,initial,workspaceAvailable=true}:{
  org:string;userId:string;initial?:string;workspaceAvailable?:boolean
}) {
  const channel=useContext(InboxContext)
  const live=channel.live&&channel.scope===userId+':'+org
  const api=useOrganizationApi()
  const cache=useQueryClient()
  const path='/'+org+'/documents'
  const key=['documents',userId,org]
  const [search,filter]=useState('')
  const [selected,select]=useState(initial && documentInput.shape.id.safeParse(initial).success?initial:'')
  const [base,setBase]=useState<DocumentInput>()
  const [draft,edit]=useState<DocumentInput>()
  const [coedit,share]=useState(false)
  const publishWindow=useRef<{id:string;revision:number;started:number}|undefined>(undefined)
  const [cursorLine,setCursorLine]=useState<number>()
  const list=useQuery({queryKey:key,queryFn:()=>api<DocumentSummary[]>(path),refetchInterval:30000,gcTime:0})
  const doc=useQuery({queryKey:[...key,selected],queryFn:()=>api<DocumentInput>(path+'/'+selected),
    enabled:!!selected,refetchInterval:live?30000:coedit?4000:15000,gcTime:0,retry:false})
  const [versions,show]=useState(false)
  const deviceKey = ['document-device-draft', userId, org]
  const device = useQuery({
    queryKey: deviceKey, queryFn: () => readDeviceDraft(userId, org),
    enabled: list.isSuccess || !!draft, networkMode: 'always', retry: false, gcTime: 0,
  })
  const local = useMutation({
    networkMode: 'always',
    mutationFn: async (action: 'store' | 'restore' | 'remove') => {
      const current = device.data
      if (action === 'store' && draft) {
        if (current?.draft.id !== draft.id && current && !window.confirm('Replace the draft saved on this device?')) return
        const stored = await saveDeviceDraft(userId, org, editable(draft), current?.receipt)
        if (!stored) {
          await device.refetch()
          throw new Error('The device draft changed in another tab. Review it before replacing it.')
        }
        cache.setQueryData(deviceKey, stored)
        toast.success('Draft saved on this device')
      }
      if (action === 'remove' && current) {
        await removeDeviceDraft(userId, org, current.receipt)
        await device.refetch()
      }
      if (action === 'restore' && current) {
        if (draft && !window.confirm('Replace the unsaved changes in this editor?')) return
        const copy = current.draft
        const latest = await api<DocumentInput>(path+'/'+copy.id).catch(error=>{
          if (copy.revision===0 && error instanceof WorkspaceApiError && error.code==='NOT_FOUND') return undefined
          throw error
        })
        if (latest) cache.setQueryData([...key, copy.id], latest)
        const alreadySaved = latest && latest.title===copy.title.trim() && latest.body===copy.body
        save.reset()
        share(false)
        show(false)
        setCursorLine(undefined)
        setBase(latest?.revision === copy.revision ? latest : undefined)
        select(latest?.id ?? '')
        edit(alreadySaved ? undefined : copy)
        if (alreadySaved) {
          toast.success('The server already has this draft.')
          await removeDeviceDraft(userId, org, current.receipt)
          await device.refetch()
        }
      }
    },
  })
  const history=useQuery({queryKey:[...key,selected,'history'],
    queryFn:()=>api<(DocumentInput & {savedAt:string})[]|null>(path+'/'+selected+'/history'),
    enabled:versions && doc.isSuccess,gcTime:0,retry:false})
  const save=useMutation({
    networkMode:'always',
    mutationFn:(input:DocumentInput)=>api<DocumentInput>(path,'PUT',input),
    onError:()=>{if(selected) void doc.refetch()},
    onMutate: input => {
      const stored = device.data
      const copy = stored?.draft
      if (copy?.id === input.id && copy.revision === input.revision &&
          copy.title.trim() === input.title && copy.body === input.body) return stored?.receipt
    },
    onSuccess:async (saved,input,receipt)=>{
      await cache.cancelQueries({queryKey:[...key,saved.id],exact:true})
      cache.setQueryData([...key,saved.id],saved)
      select(saved.id)
      if(coedit){
        setBase(saved)
        edit(current=>{
          if(current?.id!==input.id)return current
          return {
            ...editable(saved),
            title:current.title.trim()===input.title?saved.title:current.title,
            body:current.body===input.body?saved.body:current.body,
          }
        })
      }
      else edit(undefined)
      void cache.invalidateQueries({queryKey:key})
      void cache.invalidateQueries({queryKey:['workspace-content',userId,org]})
      if(receipt) {
        void removeDeviceDraft(userId,org,receipt)
          .then(()=>cache.invalidateQueries({queryKey:deviceKey,exact:true}))
          .catch(()=>toast.error('Document saved. The copy on this device could not be cleared.'))
      }
      if(!coedit)toast.success('Document saved')
    },
  })
  function open(id:string) {
    if(draft && !window.confirm('Discard unsaved document changes?')) return
    save.reset()
    share(false)
    show(false)
    setCursorLine(undefined)
    edit(id?undefined:{id:crypto.randomUUID(),title:'',body:'',revision:0})
    select(id)
  }
  const dirty=draft?.body!==base?.body||draft?.title!==base?.title
  const remote=doc.isSuccess?doc.data:undefined
  const {mutate,reset,isPending,isError,error}=save
  useEffect(()=>{
    if(!coedit||!dirty)publishWindow.current=undefined
    if(!workspaceAvailable||!coedit||!draft||!remote||isPending||local.isPending)return
    const revisionConflict=isError&&error instanceof WorkspaceApiError&&error.code==='STALE_VERSION'
    if(isError&&(!revisionConflict||remote.revision<=draft.revision))return
    if(remote.revision>draft.revision){
      const next=dirty?(base?mergeDocument(base,draft,remote):undefined):editable(remote)
      if(!next)return
      const timer=setTimeout(()=>{if(revisionConflict)reset();setBase(remote);edit(next)},0)
      return ()=>clearTimeout(timer)
    }
    if(!dirty||remote.revision!==draft.revision)return
    const parsed=documentInput.safeParse(draft)
    if(!parsed.success)return
    const now=Date.now()
    const pending=publishWindow.current
    const started=pending?.id===draft.id&&pending.revision===draft.revision?pending.started:now
    publishWindow.current={id:draft.id,revision:draft.revision,started}
    const timer=setTimeout(()=>mutate(parsed.data),Math.min(2500,Math.max(0,started+5000-now)))
    return ()=>clearTimeout(timer)
  },[coedit,base,draft,remote,dirty,isPending,isError,error,mutate,reset,local.isPending,workspaceAvailable])
  if(list.isPending && !draft) return <p role="status">Loading documents…</p>
  if(list.isError && !draft) return <Button onClick={()=>void list.refetch()}>Retry documents</Button>
  const rows=(list.data??[]).filter(d=>d.title.toLowerCase().includes(search.toLowerCase()))
  const valid=documentInput.safeParse(draft)
  const editingLocked=local.isPending||(!coedit&&save.isPending)
  const stale=draft && selected && doc.data && doc.data.revision!==draft.revision
  const merged=base&&draft&&doc.isSuccess&&stale?mergeDocument(base,draft,doc.data):undefined
  return <section className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Documents</h2>
        <p className="text-sm text-muted-foreground">Everyone in this organization can read and edit these notes.</p></div>
      <Button disabled={save.isPending||local.isPending} onClick={()=>open('')}><Plus/>New document</Button>
    </header>
    {device.data && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
      <span className="mr-auto min-w-0 wrap-anywhere">On this device · {device.data.draft.title || 'Untitled draft'}</span>
      <Button size="sm" variant="outline" disabled={save.isPending||local.isPending||!workspaceAvailable||!list.isSuccess}
        onClick={()=>local.mutate('restore')}>Restore draft</Button>
      <Button size="sm" variant="ghost" disabled={local.isPending||save.isPending}
        onClick={()=>{if(window.confirm('Remove this draft from this device?'))local.mutate('remove')}}>Remove local draft</Button>
    </div>}
    {local.isError && <p role="alert">{local.error.message || 'Could not use device storage.'}</p>}
    {(!workspaceAvailable || list.isError) && draft && <p role="status">The workspace is unavailable. You can keep editing and save a copy on this device.</p>}
    <div className="grid overflow-hidden rounded-xl border bg-card lg:min-h-96 lg:grid-cols-[16rem_1fr]">
      <aside className="space-y-2 border-b p-3 lg:border-r lg:border-b-0">
        <Input type="search" aria-label="Find documents" placeholder="Search titles…" value={search} onChange={e=>filter(e.target.value)}/>
        <div className="max-h-44 overflow-auto lg:max-h-[60vh]">
          {!rows.length && <p className="p-2 text-sm text-muted-foreground">{search?'No matching titles':'No documents yet'}</p>}
          {rows.map(row=><button key={row.id} disabled={save.isPending||local.isPending} aria-pressed={row.id===selected} onClick={()=>open(row.id)}
            className="control-focus flex w-full items-center gap-2 rounded-lg p-2 text-left text-sm hover:bg-muted aria-pressed:bg-secondary">
            <FileText className="size-4 shrink-0"/><span className="truncate">{row.title}
              <small className="block text-muted-foreground">{new Date(row.updatedAt).toLocaleDateString()}</small></span>
          </button>)}
        </div>
      </aside>
      <article className="min-w-0 space-y-4 p-5 sm:p-8">
        {draft ? <form className="grid gap-4" onSubmit={e=>{
          e.preventDefault()
          if(workspaceAvailable && valid.success && !save.isPending && !local.isPending && !stale && (!selected || doc.isSuccess)) save.mutate(valid.data)
        }}>
          {selected&&<label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={coedit} disabled={save.isPending}
              onChange={e=>share(e.target.checked)}/>
            Co-edit · publish periodically
          </label>}
          {coedit&&<p className="text-xs text-muted-foreground">{live?'Live revision updates connected.':'Checking for new revisions every 4 seconds.'} Edits publish after a short pause or about every five seconds while typing. Non-overlapping edits can combine automatically.</p>}
          {coedit&&selected&&doc.isSuccess&&import.meta.env.VITE_DOCUMENT_PRESENCE_ENABLED==='true'&&
            <DocumentPresence key={userId+':'+org+':'+selected} documentId={selected}
              revision={remote?.revision===draft.revision && !dirty?draft.revision:undefined}
              line={cursorLine} lineCount={draft.body.split('\n').length}/>}
          {coedit&&<p role="status">{save.isPending?'Publishing…':stale||save.isError||!remote?'Publishing paused. Review changes or retry.':dirty?'Unpublished edits':'Up to date · v'+draft.revision}</p>}
          <label>Title<Input required minLength={2} maxLength={120} placeholder="Project brief" value={draft.title}
            disabled={editingLocked} onChange={e=>{
              const title=e.target.value
              edit(current=>current&&{...current,title})
            }}/></label>
          <FormattedEditor label="Content" limit={8000} placeholder="Write your notes or type / for formatting…"
            busy={editingLocked} onCursorLine={setCursorLine} value={draft.body} change={body=>edit(current=>current&&{...current,body})}/>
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
          <p className="text-xs text-muted-foreground">Device drafts expire after 7 days. Use this option on a device you trust.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={local.isPending||save.isPending||device.isFetching}
              onClick={()=>local.mutate('store')}>Save on this device</Button>
            <Button disabled={(coedit&&!dirty) || !!stale || (!!selected && !doc.isSuccess) || !workspaceAvailable || !valid.success || save.isPending || local.isPending}>{save.isPending?'Saving…':'Save document'}</Button>
            <Button type="button" variant="ghost" disabled={save.isPending||local.isPending} onClick={()=>{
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
