import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckSquare, Columns3, Layers, List, Plus, Timer } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import { statusLabels } from '@/features/tasks/data/task-order'
import { taskStatuses, type TaskStatus } from '../../../shared/schemas/tasks'
import { workKinds, type OrgProject, type ProjectContents, type WorkItem } from '../../../shared/schemas/project-work'
import type { Directory } from '../../../shared/schemas/organizations'
import { useProjects, type useOrganizationApi } from './use-workspaces'

type Props = { directory: Directory; userId: string; api: ReturnType<typeof useOrganizationApi> }
const icons = { ticket: CheckSquare, sprint: Timer, epic: Layers }

function StatusControl({ status, label, onChange }: {
  status: TaskStatus; label: string; onChange?: (status: TaskStatus) => void
}) {
  if (!onChange) return <StatusBadge status={status} />
  return <label className="relative inline-flex cursor-pointer items-center rounded-md focus-within:ring-2 focus-within:ring-ring">
    <StatusBadge status={status} />
    <select className="absolute inset-0 size-full cursor-pointer opacity-0" aria-label={label} value={status}
      onChange={e => onChange(e.target.value as TaskStatus)}>
      {taskStatuses.map(s => <option key={s} value={s}>{statusLabels[s]}</option>)}
    </select>
  </label>
}

export function ProjectWorkspace(props: Props) {
  const { directory, userId, api } = props
  const [params, setParams] = useSearchParams()
  const org = directory.id
  const cache = useQueryClient()
  const list = useProjects(org)
  const projects = list.isSuccess ? list.data : []
  const selected = params.get('project') ?? projects.find(p => p.id === org)?.id ?? projects[0]?.id
  const project = projects.find(p => p.id === selected)
  useEffect(() => {
    if (!project) return
    const key = 'taskflow:workspace:v1:' + userId
    try {
      sessionStorage.setItem(key, org)
      sessionStorage.setItem(key + ':' + org, project.id)
    } catch { /* Direct links still work without browser storage. */ }
  }, [org, userId, project])
  const creating = directory.ownerId === userId && params.get('new') === 'project'
  const [name, setName] = useState('')
  const [key, setKey] = useState(() => crypto.randomUUID())
  const create = useMutation({
    mutationFn: () => api<OrgProject>('/' + org + '/projects', 'POST', { id: key, name }),
    onSuccess: async saved => {
      setName('')
      setKey(crypto.randomUUID())
      await cache.invalidateQueries({ queryKey: ['project-work', userId, org] })
      setParams({ project: saved.id })
    },
  })
  if (list.isError) return <Button variant="outline" onClick={() => void list.refetch()}>Retry loading projects</Button>
  if (list.isPending) return <p role="status">Loading projects…</p>
  return <section className="space-y-5">
    <div className="flex flex-wrap items-end gap-3">
      {projects.length > 0 && <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-muted-foreground">Active project
        <TaskSelect className="max-w-sm text-foreground" value={project?.id ?? ''} onChange={e => setParams({ project: e.target.value })}>
          {!project && <option value="">Choose a project</option>}
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </TaskSelect>
      </label>}
      {directory.ownerId === userId && !creating && <Button variant="outline" onClick={() => setParams({ project: selected, new: 'project' })}><Plus />Create project</Button>}
    </div>
    {creating && <form className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4" onSubmit={e => { e.preventDefault(); create.mutate() }}>
      <label className="grid flex-1 gap-2 text-sm">Project name<Input autoFocus placeholder="e.g. Mobile launch" maxLength={100} value={name}
        onChange={e => { setName(e.target.value); setKey(crypto.randomUUID()) }} /></label>
      <Button disabled={create.isPending || name.trim().length < 2}>Create project</Button>
      <Button disabled={create.isPending} variant="ghost" type="button" onClick={() => setParams(project ? { project: project.id } : {})}>Cancel</Button>
      {create.isError && <p role="alert">{create.error.message}</p>}
    </form>}
    {!project && <p>{projects.length ? 'Choose an available project.' : 'Ask the organization owner to grant you project access.'}</p>}
    {project && <ProjectPanel key={project.id} {...props} project={project} />}
  </section>
}

function ProjectPanel({ project, api, directory, userId }: Props & { project: OrgProject }) {
  const cache = useQueryClient()
  const scope = ['project-work', userId, directory.id]
  const path = '/' + directory.id + '/projects/' + project.id
  const details = useQuery({ queryKey: [...scope, project.id], queryFn: () => api<ProjectContents>(path), retry: false, gcTime: 0, refetchInterval: 15000 })
  const [kind, setKind] = useState<WorkItem['kind']>('ticket')
  const [title, setTitle] = useState('')
  const [id, setId] = useState(() => crypto.randomUUID())
  const [board, setBoard] = useState(false)
  const owner = directory.ownerId === userId
  const save = useMutation({ mutationFn: (work: () => Promise<void>) => work(), onSettled: () => cache.invalidateQueries({ queryKey: scope }) })
  if (details.isError) return <Button variant="outline" onClick={() => void details.refetch()}>Project unavailable · Retry</Button>
  if (details.isPending) return <p role="status">Loading project…</p>
  const items = details.data.items
  function renderItem(item: WorkItem) {
    const Icon = icons[item.kind]
    return <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 shadow-sm">
      <div className="min-w-0 space-y-1">
        <span className="flex items-center gap-1 text-xs capitalize text-muted-foreground"><Icon className="size-4 text-primary" />{item.kind}</span>
        <span className="break-words text-sm font-medium">{item.title}</span>
      </div>
      <StatusControl status={item.status} label={'Status for ' + item.title} onChange={status => save.mutate(() => api(path + '/items/' + item.id, 'PATCH', { status }))} />
    </li>
  }
  return <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center gap-3 border-b pb-3">
      <h2 className="break-all text-xl font-semibold">{project.name}</h2>
      <StatusControl label="Project status" status={project.status} onChange={owner ? status => save.mutate(() => api(path, 'PATCH', { status })) : undefined} />
      <div className="ml-auto flex gap-1">
        <Button size="sm" variant={board ? 'ghost' : 'secondary'} aria-pressed={!board} onClick={() => setBoard(false)}><List />List</Button>
        <Button size="sm" variant={board ? 'secondary' : 'ghost'} aria-pressed={board} onClick={() => setBoard(true)}><Columns3 />Board</Button>
      </div>
    </div>
    {owner && directory.people.length > 0 && <details><summary className="cursor-pointer text-sm font-medium">Manage project editors</summary>
      {directory.people.map(m => <label key={m.id} className="flex gap-2 py-2 text-sm">
        <input type="checkbox" checked={details.data.members.includes(m.id)} onChange={e => {
          const grant = e.target.checked
          save.mutate(() => api(path + '/members', 'PUT', { member: m.id, grant }))
        }} />{m.userId}</label>)}</details>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
      e.preventDefault()
      save.mutate(async () => {
        await api(path + '/items', 'POST', { id, kind, title })
        setTitle('')
        setId(crypto.randomUUID())
      })
    }}>
      <label className="grid gap-1 text-sm">Type<TaskSelect value={kind} onChange={e => {
        setKind(e.target.value as typeof kind)
        setId(crypto.randomUUID())
      }}>{workKinds.map(k => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}</TaskSelect></label>
      <label className="grid min-w-40 flex-1 gap-1 text-sm">Title<Input className="h-10" value={title} maxLength={160} placeholder={'New ' + kind + ' title'} onChange={e => { setTitle(e.target.value); setId(crypto.randomUUID()) }} /></label>
      <Button className="h-10" disabled={title.trim().length < 3}><Plus />Add {kind}</Button>
    </form>
    {!items.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Add your first ticket, sprint or epic above.</p>}
    {board ? <div className="grid gap-3 lg:grid-cols-3">{taskStatuses.map(status => {
      const rows = items.filter(item => item.status === status)
      return <section key={status} className="min-w-0 rounded-xl bg-muted p-3">
        <h3 className="mb-3 flex items-center gap-2 text-sm"><StatusBadge status={status} />{rows.length}</h3>
        <ul className="space-y-2">{rows.map(renderItem)}</ul>
      </section>
    })}</div> : <ul className="space-y-2">{items.map(renderItem)}</ul>}
    {save.isError && <p role="alert">{save.error.message}</p>}
  </fieldset>
}
