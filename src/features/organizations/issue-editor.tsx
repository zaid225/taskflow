import { IssueDescription } from './issue-description'
import { LabelPicker } from './label-picker'
import { branchName, reference } from './issue-tools'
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
import { issueNames,issueStatuses } from '../../../shared/schemas/issue-workflow'
import { issueFields, type WorkItem, type WorkChange } from '../../../shared/schemas/project-work'
import { taskPriorities, taskStatuses } from '../../../shared/schemas/tasks'
import { useOrganizationApi } from './use-workspaces'

const templates = {
  'Bug report': 'What went wrong?\n\nSteps to reproduce\n1. \n\nExpected result\n\nActual result\n\nEnvironment\n',
  'Feature request': 'Who needs this?\n\nProblem\n\nProposed change\n\nAcceptance criteria\n- ',
  'Sprint goal': 'Goal\n\nCommitted work\n\nRisks and dependencies\n\nDefinition of done\n',
  'Release checklist': 'Release scope\n\n- Review changes\n- Verify tests\n- Confirm rollback plan\n- Run smoke checks',
}
type Props = {
  images:boolean
  items:WorkItem[]
  advanced?:boolean
  following?:boolean
  rules?:WorkflowSettings
  item: WorkItem
  roster: Map<string,string>
  path: string
  scope: string[]
  close: () => void
}

export function IssueEditor({images,items,advanced,following,rules,item, roster, path, scope, close}: Props) {
  const [uploading,setUploading]=useState(false)
  const [initial] = useState(item)
  const [labels,setLabels] = useState(initial.labels??[])
  const [form,setForm] = useState({
    title: initial.title, description: initial.description, priority: initial.priority,
    ...(advanced && initial.kind==='ticket'?{parentId:initial.parentId??null,blockers:initial.blockers??[]}:{}),
    status: initial.status, points: initial.points, assignee: initial.assignee,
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
  const tickets=items.filter(t=>t.kind==='ticket' && t.id!==item.id)
  const subscription=useMutation({
    mutationFn:()=>api(path+'/items/'+item.id+'/subscription','PUT',{following:!following}),
    onSuccess:()=>cache.invalidateQueries({queryKey:scope}),
  })
  const parsed = issueFields.safeParse({...form,labels})
  const changed = Object.entries(form).some(([k,v])=>initial[k as keyof WorkItem] !== v) || JSON.stringify(labels)!==JSON.stringify(initial.labels??[])
  const stale = item.revision !== initial.revision
  function dismiss() {
    if (uploading||save.isPending) return
    if (changed || composing) setDiscard(true)
    else close()
  }
  return <Sheet open onOpenChange={open=>{if(!open)dismiss()}}>
    <SheetContent className="overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-4xl sm:p-8">
      <SheetHeader className="p-0">
        <SheetTitle className="capitalize">Edit {item.kind} · {reference(item.id)}</SheetTitle>
        <SheetDescription>Changes are shared with this project’s editors.</SheetDescription>
      </SheetHeader>
      <form onSubmit={e=>{
        e.preventDefault()
        if (!uploading && !composing && parsed.success && !stale && !save.isPending && changed) save.mutate(parsed.data)
      }}>
        <fieldset disabled={uploading||save.isPending} className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1.5">
          <div className="grid min-w-0 content-start gap-4">
          <label>Title<Input required maxLength={160} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
          {!form.description && <label>Start from a template<TaskSelect value="" onChange={e=>{
            const description=templates[e.target.value as keyof typeof templates]
            if(description) setForm({...form,description})
          }}><option value="">Blank description</option>{Object.keys(templates).map(name=><option key={name}>{name}</option>)}</TaskSelect></label>}
          <IssueDescription path={path+'/items/'+item.id} enabled={images} busy={uploading} pending={setUploading}
            value={form.description} change={description=>setForm(current=>({...current,description}))}/>
          </div>
          <div className="grid min-w-0 content-start gap-4 rounded-xl bg-muted/60 p-4 text-sm">
          <h3 className="font-semibold">Properties</h3>
          {advanced && <Button type="button" variant="outline" size="sm" disabled={subscription.isPending}
            onClick={()=>subscription.mutate()}>{following?'Unsubscribe':'Subscribe to comments'}</Button>}
          {subscription.isError && <p role="alert">{subscription.error.message}</p>}
          <div className="grid grid-cols-2 gap-3">
            <label>Status<TaskSelect value={form.status} onChange={e=>setForm({...form,status:e.target.value as WorkItem['status']})}>
              {(advanced?issueStatuses:taskStatuses).map(s=><option key={s} value={s}>{{...issueNames,...rules?.names}[s]}</option>)}
            </TaskSelect></label>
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
            <label>Parent issue<TaskSelect value={form.parentId??''} onChange={e=>setForm({...form,parentId:e.target.value||null})}>
              <option value="">No parent</option>
              {tickets.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}
            </TaskSelect></label>
            <details><summary className="cursor-pointer">Blocked by · {form.blockers?.length??0}</summary>
              <div className="max-h-44 overflow-auto">{tickets.map(t=><label className="grid-cols-[auto_1fr] py-1" key={t.id}>
                <input type="checkbox" checked={form.blockers?.includes(t.id)??false} onChange={e=>setForm({...form,blockers:e.target.checked?
                  [...form.blockers??[],t.id]:form.blockers?.filter(b=>b!==t.id)})}/>
                {t.title} · {issueNames[t.status]}</label>)}</div>
            </details>
            {tickets.filter(t=>t.parentId===item.id||t.blockers?.includes(item.id)).map(t=>
              <p key={t.id} className="wrap-anywhere">{t.parentId===item.id?'Child':'Blocks'} · {t.title} · {issueNames[t.status]}</p>)}
          </>}
          <LabelPicker catalog={rules?.labels} selected={labels} change={setLabels}/>
          </div>
          <div className="space-y-3 lg:col-span-2">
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
            <Button type="button" variant="ghost" onClick={async()=>{
              try {
                const url=new URL(location.href)
                url.searchParams.delete('layout')
                await navigator.clipboard.writeText(url.href)
                toast.success('Project link copied')
              }
              catch { toast.error('Copy the link from your address bar.') }
            }}><Link2/>Copy link</Button>
            <Button type="button" variant="ghost" title={branchName(item)} onClick={async()=>{
              try {await navigator.clipboard.writeText(branchName(item)); toast.success('Branch name copied')}
              catch {toast.error('Could not copy the branch name.')}
            }}>Copy branch name</Button>
          </div>}
          </div>
        </fieldset>
      </form>
      <IssueThread roster={roster} path={path+'/items/'+initial.id+'/comments'} onDirty={setComposing}/>
    </SheetContent>
  </Sheet>
}
