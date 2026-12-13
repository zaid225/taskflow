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
import { TaskSelect, TaskTextarea } from '@/features/tasks/components/task-fields'
import { statusLabels } from '@/features/tasks/data/task-order'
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
  rules?:WorkflowSettings
  item: WorkItem
  roster: Map<string,string>
  path: string
  scope: string[]
  close: () => void
}

export function IssueEditor({rules,item, roster, path, scope, close}: Props) {
  const [initial] = useState(item)
  const [labels,setLabels] = useState(initial.labels?.join(', ') ?? '')
  const [form,setForm] = useState({
    title: initial.title, description: initial.description, priority: initial.priority,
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
  const parsed = issueFields.safeParse({...form,labels:[...new Set(labels.split(',').map(s=>s.trim()).filter(Boolean))]})
  const changed = Object.entries(form).some(([k,v])=>initial[k as keyof WorkItem] !== v) || labels !== initial.labels?.join(', ')
  const stale = item.revision !== initial.revision
  function dismiss() {
    if (save.isPending) return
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
        if (!composing && parsed.success && !stale && !save.isPending && changed) save.mutate(parsed.data)
      }}>
        <fieldset disabled={save.isPending} className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1.5">
          <div className="grid min-w-0 content-start gap-4">
          <label>Title<Input required maxLength={160} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
          {!form.description && <label>Start from a template<TaskSelect value="" onChange={e=>{
            const description=templates[e.target.value as keyof typeof templates]
            if(description) setForm({...form,description})
          }}><option value="">Blank description</option>{Object.keys(templates).map(name=><option key={name}>{name}</option>)}</TaskSelect></label>}
          <label>Description<TaskTextarea className="min-h-40 lg:min-h-72" placeholder="Context, requirements and acceptance criteria" maxLength={2000}
            value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
          </div>
          <div className="grid min-w-0 content-start gap-4 rounded-xl bg-muted/60 p-4 text-sm">
          <h3 className="font-semibold">Properties</h3>
          <div className="grid grid-cols-2 gap-3">
            <label>Status<TaskSelect value={form.status} onChange={e=>setForm({...form,status:e.target.value as WorkItem['status']})}>
              {taskStatuses.map(s=><option key={s} value={s}>{rules?.names[s]??statusLabels[s]}</option>)}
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
          {!!rules?.labels.length && <label>Add a workspace label
            <TaskSelect value="" onChange={e=>{if(e.target.value)setLabels([labels,e.target.value].filter(Boolean).join(', '))}}>
              <option value="">Choose a label…</option>
              {[...new Set(rules.labels.map(l=>l.group))].map(group=><optgroup key={group} label={group}>
                {rules.labels.filter(l=>l.group===group).map(l=><option key={l.name} disabled={labels.split(',').some(s=>s.trim()===l.name)}>{l.name}</option>)}
              </optgroup>)}
            </TaskSelect>
          </label>}
          <label>Labels (up to 8, comma separated)<Input value={labels} placeholder="Design, API, Release" onChange={e=>setLabels(e.target.value)}/></label>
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
      <IssueThread path={path+'/items/'+initial.id+'/comments'} onDirty={setComposing}/>
    </SheetContent>
  </Sheet>
}
