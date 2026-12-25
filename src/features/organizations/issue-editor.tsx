import { laneOptions,laneChange } from './issue-lanes'
import { IssueTemplate } from './issue-template'
import { IssueDescription } from './issue-description'
import { LabelPicker } from './label-picker'
import { DependencyMap } from './dependency-map'
import { dependencyTrace, hierarchy, branchName, reference } from './issue-tools'
import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { IssueThread } from './issue-thread'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link2 } from 'lucide-react'
import { toast } from 'sonner'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { PriorityBadge, StatusBadge } from '@/features/tasks/components/task-badges'
import { issueNames } from '../../../shared/schemas/issue-workflow'
import { issueFields, type OrgProject, type WorkItem, type WorkChange } from '../../../shared/schemas/project-work'
import { taskPriorities } from '../../../shared/schemas/tasks'
import { useOrganizationApi } from './use-workspaces'

type Props = {
  targets?:OrgProject[]
  full?:boolean
  expand?:()=>void
  images:boolean
  items:WorkItem[]
  advanced?:boolean
  following?:boolean
  rules?:WorkflowSettings
  item: WorkItem
  projectName: string
  issueHref: string
  roster: Map<string,string>
  path: string
  scope: string[]
  close: () => void
}

export function IssueEditor({targets,full,expand,images,items,advanced,following,rules,item,projectName,issueHref,roster,path,scope,close}: Props) {
  const [uploading,setUploading]=useState(false)
  const [initial] = useState(item)
  const [labels,setLabels] = useState(initial.labels??[])
  const options=laneOptions(advanced,rules)
  const [form,setForm] = useState({
    title: initial.title, description: initial.description, priority: initial.priority,
    ...(advanced && initial.kind==='ticket'?{parentId:initial.parentId??null,blockers:initial.blockers??[]}:{}),
    lane:initial.lane??undefined, status: initial.status, points: initial.points, assignee: initial.assignee,
    startDate: initial.startDate, dueDate: initial.dueDate, revision: initial.revision,
  })
  const [composing,setComposing] = useState(false)
  const [discard,setDiscard] = useState(false)
  const api = useOrganizationApi()
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (input:WorkChange) => api(path+'/items/'+initial.id,'PATCH',input),
    onSuccess: async () => {
      await cache.invalidateQueries({queryKey:scope})
      toast.success('Changes saved')
      if (!composing) close()
    },
    onError: () => cache.invalidateQueries({queryKey:scope}),
  })
  const progress=advanced?hierarchy(items).stats.get(item.id):undefined
  const tickets=items.filter(t=>t.kind==='ticket' && t.id!==item.id)
  const trace=dependencyTrace(tickets,item.id,form.blockers??[],form.parentId)
  const [original,pick]=useState('')
  const duplicate=useMutation({
    mutationFn:()=>api(path+'/items/'+item.id+'/duplicate','PUT',{target:original,revision:initial.revision}),
    onSuccess:async()=>{
      await cache.invalidateQueries({queryKey:scope})
      toast.success('Duplicate linked and cancelled')
      close()
    },
    onError:()=>cache.invalidateQueries({queryKey:scope}),
  })
  const subscription=useMutation({
    mutationFn:()=>api(path+'/items/'+item.id+'/subscription','PUT',{following:!following}),
    onSuccess:()=>cache.invalidateQueries({queryKey:scope}),
  })
  const [target,setTarget]=useState(initial.linkedProject??'')
  const relink=!!targets && item.kind==='ticket' && target!==(initial.linkedProject??'')
  const parsed = issueFields.safeParse({...form,labels,...(relink?{linkedProject:target||null}:{})})
  const savedLane=rules?.lanes?.find(lane=>lane.id===item.lane)
  const changed = relink || Object.entries(form).some(([field,value])=>field==='blockers'
    ? JSON.stringify(value) !== JSON.stringify(initial.blockers??[])
    : (initial[field as keyof WorkItem]??null) !== (value??null)) || JSON.stringify(labels)!==JSON.stringify(initial.labels??[])
  const stale = item.revision !== initial.revision
  function dismiss() {
    if (uploading||duplicate.isPending||save.isPending) return
    if (changed || composing) setDiscard(true)
    else close()
  }
  return <Sheet open onOpenChange={open=>{if(!open)dismiss()}}>
    <SheetContent className={'overflow-y-auto p-5 data-[side=right]:w-full sm:p-8 '+(full?'data-[side=right]:sm:max-w-none':'data-[side=right]:sm:max-w-4xl')}>
      <SheetHeader className={'w-full border-b p-0 pb-4 pr-7 '+(full?'mx-auto max-w-6xl':'')}>
        <p className="text-xs text-muted-foreground wrap-anywhere">{projectName} / {reference(item.id,item.issueNumber,item.issueKey)}</p>
        <SheetTitle className="wrap-anywhere sm:text-xl">{item.title}</SheetTitle>
        <SheetDescription className="sr-only">Edit this {item.kind} or read the project discussion.</SheetDescription>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={item.status} label={savedLane?.name ?? rules?.names[item.status]}
            color={savedLane?.color ?? rules?.colors?.[item.status]}/>
          <PriorityBadge priority={item.priority}/>
          <div className="flex flex-wrap gap-1 sm:ml-auto">
            <Button type="button" size="sm" variant="ghost" onClick={async()=>{
              try {
                await navigator.clipboard.writeText(new URL(issueHref,window.location.origin).href)
                toast.success('Issue link copied')
              } catch {toast.error('Copy the link from your address bar.')}
            }}><Link2/>Copy link</Button>
            {expand&&<Button variant="outline" size="sm" onClick={expand}>{full?'Compact editor':'Open full page'}</Button>}
          </div>
        </div>
      </SheetHeader>
      <div className={full?'mx-auto grid w-full max-w-6xl gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,21rem)] lg:gap-x-8':'space-y-4'}>
      <form className={full?'lg:contents':undefined} onSubmit={e=>{
        e.preventDefault()
        if (!duplicate.isPending && !uploading && !composing && parsed.success && !stale && !save.isPending && changed) save.mutate(parsed.data)
      }}>
        <fieldset disabled={uploading||duplicate.isPending||save.isPending} className={'grid min-w-0 gap-4 [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1.5 '+(full?'lg:contents':'lg:grid-cols-[minmax(0,1fr)_19rem]')}>
          <div className="grid min-w-0 content-start gap-4 lg:col-start-1">
          <label>Title<Input required maxLength={160} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
          {!form.description && <IssueTemplate rules={rules} apply={description=>setForm({...form,description})}/>}
          <IssueDescription path={path+'/items/'+item.id} enabled={images} busy={uploading} pending={setUploading}
            value={form.description} change={description=>setForm(current=>({...current,description}))}/>
          </div>
          <div className={'grid min-w-0 content-start gap-4 rounded-xl border bg-muted/35 p-4 text-sm '+(full?'lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:self-start':'')}>
          <h3 className="font-semibold">Properties</h3>
          {advanced && <Button type="button" variant="outline" size="sm" disabled={subscription.isPending}
            onClick={()=>subscription.mutate()}>{following?'Unsubscribe':'Subscribe to comments'}</Button>}
          {subscription.isError && <p role="alert">{subscription.error.message}</p>}
          <div className="grid grid-cols-2 gap-3">
            <label>Status<TaskSelect value={form.lane??form.status} onChange={e=>setForm({...form,...laneChange(options.find(o=>o.id===e.target.value)!)})}>
              {options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
            </TaskSelect></label>
            {targets && item.kind==='ticket' && <label>Linked project
              <TaskSelect value={target} onChange={e=>setTarget(e.target.value)}>
                <option value="">No project</option>
                {targets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
              </TaskSelect>
              <span className="text-xs text-muted-foreground">Only people with edit access to both spaces will see this link.</span>
            </label>}
            <label>Priority<TaskSelect value={form.priority} onChange={e=>setForm({...form,priority:e.target.value as WorkItem['priority']})}>
              {taskPriorities.map(p=><option key={p} value={p}>{p}</option>)}
            </TaskSelect></label>
            <label>Assignee<TaskSelect value={form.assignee??''} onChange={e=>setForm({...form,assignee:e.target.value||null})}>
              <option value="">Unassigned</option>
              {[...roster].map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </TaskSelect></label>
            <label>Estimate (points)<Input type="number" placeholder="Unestimated" min={0} max={100} value={form.points??''}
              onChange={e=>setForm({...form,points:e.target.value ? Number(e.target.value) : null})}/></label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>Start date<Input type="date" value={form.startDate??''} onChange={e=>setForm({...form,startDate:e.target.value||null})}/></label>
            <label>Due date<Input type="date" value={form.dueDate??''} onChange={e=>setForm({...form,dueDate:e.target.value||null})}/></label>
          </div>
          {advanced && item.kind==='ticket' && <>
            {!!progress?.total && <label>Sub-issues · {progress.done} of {progress.total} complete
              <progress className="w-full accent-primary" max={progress.total} value={progress.done}/>
            </label>}
            {initial.duplicateOf && <p>Duplicate of {tickets.find(t=>t.id===initial.duplicateOf)?.title??'unavailable issue'}. Reopening removes the link.</p>}
            {item.issueKey && !initial.assignee && initial.status!=='done' && initial.status!=='cancelled' &&
              <details><summary className="control-focus cursor-pointer">Mark as duplicate</summary>
                <label>Original issue<TaskSelect value={original} onChange={e=>pick(e.target.value)}>
                  <option value="">Choose an issue…</option>
                  {tickets.filter(t=>t.status!=='cancelled').map(t=><option key={t.id} value={t.id}>{t.issueKey} · {t.title}</option>)}
                </TaskSelect></label>
                <p className="text-xs text-muted-foreground">Save other edits before linking. Comments stay on this issue.</p>
                <Button type="button" variant="outline" disabled={!original||changed||composing||stale||duplicate.isPending||save.isPending} onClick={()=>{
                  if(window.confirm('Cancel this duplicate and link it to the selected original?'))duplicate.mutate()
                }}>{duplicate.isPending?'Linking…':'Link and cancel duplicate'}</Button>
                {duplicate.isError && <p role="alert">{duplicate.error.message}</p>}
              </details>}
            <label>Parent issue<TaskSelect value={form.parentId??''} onChange={e=>setForm({...form,parentId:e.target.value||null})}>
              <option value="">No parent</option>
              {tickets.map(t=><option key={t.id} value={t.id} disabled={trace.invalidParents.has(t.id)}>{t.title}</option>)}
            </TaskSelect></label>
            <details><summary className="cursor-pointer">Blocked by · {form.blockers?.length??0}</summary>
              <div className="max-h-44 overflow-auto">{tickets.map(t=><label className="grid-cols-[auto_1fr] py-1" key={t.id}>
                <input type="checkbox" disabled={trace.cycleRisks.has(t.id)&&!form.blockers?.includes(t.id)} checked={form.blockers?.includes(t.id)??false} onChange={e=>setForm({...form,blockers:e.target.checked?
                  [...form.blockers??[],t.id]:form.blockers?.filter(b=>b!==t.id)})}/>
                {t.title} · {rules?.names[t.status]??issueNames[t.status]}</label>)}</div>
            </details>
            <DependencyMap trace={trace} title={form.title} rules={rules}/>
            {tickets.filter(t=>t.parentId===item.id||t.blockers?.includes(item.id)).map(t=>
              <p key={t.id} className="wrap-anywhere">{t.parentId===item.id?'Child':'Blocks'} · {t.title} · {rules?.names[t.status]??issueNames[t.status]}</p>)}
          </>}
          <LabelPicker catalog={rules?.labels} selected={labels} change={setLabels}/>
          </div>
          <div className={'space-y-3 '+(full?'lg:col-start-1':'lg:col-span-2')}>
          {!parsed.success && <p role="alert">{parsed.error.issues[0].message}</p>}
          {stale && <p role="alert">Someone updated this item. Copy any unsaved work and reopen the item before editing.</p>}
          {save.isError && <p role="alert">{save.error.message}</p>}
          {composing && <p className="text-xs">Post or clear your comment before saving item changes.</p>}
          {discard ? <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" onClick={close}>Discard changes</Button>
            <Button type="button" variant="outline" onClick={()=>setDiscard(false)}>Keep editing</Button>
          </div> : <div className="flex flex-wrap gap-2">
            <Button disabled={composing || stale || !changed || !parsed.success}>{save.isPending?'Saving…':'Save changes'}</Button>
            <Button type="button" variant="outline" onClick={dismiss}>Cancel</Button>
            <Button type="button" variant="ghost" title={branchName(item)} onClick={async()=>{
              try {await navigator.clipboard.writeText(branchName(item)); toast.success('Branch name copied')}
              catch {toast.error('Could not copy the branch name.')}
            }}>Copy branch name</Button>
          </div>}
          </div>
        </fieldset>
      </form>
      <div className="min-w-0 lg:col-start-1">
        <IssueThread roster={roster} path={path+'/items/'+initial.id+'/comments'} onDirty={setComposing} imagesPath={images?path+'/items/'+initial.id+'/images':undefined} onUploading={setUploading}/>
      </div>
      </div>
    </SheetContent>
  </Sheet>
}
