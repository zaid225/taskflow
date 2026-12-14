import { GithubReviews } from './github-reviews'
import { LabelPicker } from './label-picker'
import { similarItem } from './issue-tools'
import { SettingsPanel, WorkspaceLogo } from './workspace-settings'
import { Backlog, RepositoryPanel } from './project-planning'
import type { PlanningData } from '../../../shared/schemas/project-work'
import { useEffect, useRef, useState } from 'react'
import { decodeView } from './issue-views'
import { useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IssueBrowser } from './issue-browser'
import { IssueEditor } from './issue-editor'
import { toast } from 'sonner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Ellipsis, Columns3, GitBranch, ListTree, Plug, Settings, List, Plus } from 'lucide-react'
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
    {!project && <div className="flex flex-wrap items-end gap-3">
      {projects.length > 0 && <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-muted-foreground">Active project
        <TaskSelect className="max-w-sm text-foreground" value="" onChange={e => setParams({ project: e.target.value })}>
          <option value="">Choose a project</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </TaskSelect>
      </label>}
      {directory.ownerId === userId && !creating && <Button variant="outline" onClick={() => setParams({ project: selected, new: 'project' })}><Plus />Create project</Button>}
    </div>}
    {creating && <form className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4" onSubmit={e => { e.preventDefault(); create.mutate() }}>
      <label className="grid flex-1 gap-2 text-sm">Project name<Input autoFocus placeholder="e.g. Mobile launch" maxLength={100} value={name}
        onChange={e => { setName(e.target.value); setKey(crypto.randomUUID()) }} /></label>
      <Button disabled={create.isPending || name.trim().length < 2}>Create project</Button>
      <Button disabled={create.isPending} variant="ghost" type="button" onClick={() => setParams(project ? { project: project.id } : {})}>Cancel</Button>
      {create.isError && <p role="alert">{create.error.message}</p>}
    </form>}
    {!project && <p>{projects.length ? 'Choose an available project.' : 'Ask the organization owner to grant you project access.'}</p>}
    {project && <ProjectPanel key={userId+':'+project.id+':'+(params.get('layout')??'')} {...props} project={project} projects={projects} />}
  </section>
}

function ProjectPanel({ project, projects, api, directory, userId }: Props & { project: OrgProject; projects: OrgProject[] }) {
  const cache = useQueryClient()
  const scope = ['project-work', userId, directory.id]
  const path = '/' + directory.id + '/projects/' + project.id
  const details = useQuery({ queryKey: [...scope, project.id], queryFn: () => api<ProjectContents>(path), retry: false, gcTime: 0, refetchInterval: 15000 })
  const [kind, setKind] = useState<WorkItem['kind']>('ticket')
  const [title, setTitle] = useState('')
  const [id, setId] = useState(() => crypto.randomUUID())
  const [params, setParams] = useSearchParams()
  const [layout] = useState(()=>decodeView(params.get('layout')))
  const [view, setView] = useState(layout?.board?'Board':'List')
  const [labels,setLabels]=useState<string[]>([])
  const [creatingIssue, setCreatingIssue] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const workView = ['List','Board','Backlog'].includes(view)
  function closeComposer() {
    setCreatingIssue(false)
    trigger.current?.focus()
  }
  const planning = view === 'Backlog' || view === 'GitHub'
  const plan = useQuery({
    queryKey: [...scope, project.id, 'planning'],
    queryFn: () => api<PlanningData>(path + '/planning'),
    enabled: planning, retry: false, gcTime: 0, refetchInterval: 15000,
  })
  const owner = directory.ownerId === userId
  const save = useMutation({ mutationFn: (work: () => Promise<void>) => work(), onSettled: () => cache.invalidateQueries({ queryKey: scope }) })
  if (details.isError) return <Button variant="outline" onClick={() => void details.refetch()}>Project unavailable · Retry</Button>
  if (details.isPending) return <p role="status">Loading project…</p>
  const items = details.data.items
  const roster = new Map<string,string>([['owner',owner?'You (owner)':'Project owner']])
  for (const m of directory.people) {
    if (details.data.members.includes(m.id)) roster.set(m.id,m.userId===userId?'You':m.userId)
  }
  const similar = similarItem(items,kind,title)
  const active = items.find(i=>i.id===params.get('issue'))
  function open(item?:WorkItem) {
    const next = new URLSearchParams(params)
    next.set('project',project.id)
    if (item) next.set('issue',item.id)
    else next.delete('issue')
    setParams(next,{replace:true})
  }
  return <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center gap-3 border-b pb-3">
      <WorkspaceLogo name={project.name} path={path}/>
      <TaskSelect aria-label="Active project" className="max-w-64 flex-1 border-transparent text-lg font-semibold md:text-lg"
        value={project.id} onChange={e=>setParams(e.target.value==='new'?{project:project.id,new:'project'}:{project:e.target.value})}>
        {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        {owner && <option value="new">+ Create project</option>}
      </TaskSelect>
      <StatusControl label="Project status" status={project.status} onChange={owner ? status => save.mutate(() => api(path, 'PATCH', { status })) : undefined} />
      {workView && <Button ref={trigger} className="ml-auto" aria-expanded={creatingIssue} onClick={()=>setCreatingIssue(!creatingIssue)}>
        <Plus/>{creatingIssue?'Hide form':'New issue'}
      </Button>}
    </div>
    <nav aria-label="Project views" className="flex flex-wrap items-center gap-1">
      {([['List', List], ['Board', Columns3], ['Backlog', ListTree]] as const).map(([name, Icon]) =>
        <Button key={name} size="sm" variant={view === name ? 'secondary' : 'ghost'} aria-pressed={view === name} onClick={() => setView(name)}><Icon />{name}</Button>)}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant={workView?'ghost':'secondary'} size="sm" aria-label="More project tools"><Ellipsis/>{workView?'More':view}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {([['GitHub', GitBranch], ['MCP', Plug], ['Settings', Settings]] as const).map(([name,Icon])=>
            <DropdownMenuItem key={name} onSelect={()=>setView(name)}><Icon/>{name}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
    {view === 'Settings' && <SettingsPanel path={path} name={project.name} owner={owner}/>}
    {view === 'Settings' && owner && directory.people.length > 0 && <details><summary className="cursor-pointer text-sm font-medium">Manage project editors</summary>
      {directory.people.map(m => <label key={m.id} className="flex gap-2 py-2 text-sm">
        <input type="checkbox" checked={details.data.members.includes(m.id)} onChange={e => {
          const grant = e.target.checked
          save.mutate(() => api(path + '/members', 'PUT', { member: m.id, grant }))
        }} />{m.userId}</label>)}</details>}
    {view === 'MCP' && <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
      <h3 className="text-base font-semibold">Connect an MCP client</h3>
      <p>Run the local server from the TaskFlow source folder. It reads this project’s work using your current Clerk session.</p>
      <pre className="overflow-auto rounded-lg bg-muted p-3">{[
        'node scripts/taskflow-mcp.mjs',
        'TASKFLOW_ORIGIN=' + window.location.origin,
        'TASKFLOW_ORG_ID=' + directory.id,
        'TASKFLOW_PROJECT_ID=' + project.id,
      ].join('\n')}</pre>
      <p>Set the three environment variables above in your client. Supply TASKFLOW_SESSION_TOKEN through its secret manager. Never paste a session token into a chat.</p>
      <p className="text-muted-foreground">Read-only by default. Enable TASKFLOW_MCP_ALLOW_WRITES=true only for a trusted client with tool approvals. See docs/project-planning.md for setup.</p>
    </section>}
    {workView && creatingIssue && <form className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3 shadow-sm"
      onKeyDown={e=>{if(e.key==='Escape') closeComposer()}} onSubmit={e => {
      e.preventDefault()
      save.mutate(async () => {
        await api(path + '/items', 'POST', { id, kind, title, ...(labels.length?{labels}:{}) })
        setLabels([])
        toast.success(kind[0].toUpperCase()+kind.slice(1)+' created')
        setKind('ticket')
        setTitle('')
        setCreatingIssue(false)
        setId(crypto.randomUUID())
      })
    }}>
      <label className="grid gap-1 text-sm">Type<TaskSelect value={kind} onChange={e => {
        setKind(e.target.value as typeof kind)
        setId(crypto.randomUUID())
      }}>{workKinds.map(k => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}</TaskSelect></label>
      <label className="grid min-w-40 flex-1 gap-1 text-sm">Title<Input autoFocus required className="h-10" value={title} maxLength={160} placeholder={'New ' + kind + ' title'} onChange={e => { setTitle(e.target.value); setId(crypto.randomUUID()) }} /></label>
      <Button className="h-10" disabled={title.trim().length < 3}><Plus />Add {kind}</Button>
      <details className="w-full">
        <summary className="control-focus cursor-pointer rounded text-sm font-medium">Labels · {labels.length ? labels.join(', '):'Add labels'}</summary>
        <div className="mt-2 max-w-sm"><LabelPicker catalog={details.data.rules?.labels} selected={labels}
          change={next=>{setLabels(next);setId(crypto.randomUUID())}}/></div>
      </details>
      {similar && <p role="status" className="w-full text-sm">A {kind} with this title already exists. <button type="button" className="control-focus text-primary underline" onClick={()=>open(similar)}>Review existing {kind}</button></p>}
    </form>}
    {view==='GitHub' && details.data.reviews && <GithubReviews path={path}/>}
    {planning && plan.isPending && <p role="status">Loading project plan…</p>}
    {planning && plan.isError && <Button variant="outline" onClick={() => void plan.refetch()}>Planning unavailable · Retry</Button>}
    {planning && plan.isSuccess && (() => {
      const Panel = view === 'GitHub' ? RepositoryPanel : Backlog
      return <Panel preferenceKey={['taskflow:capacity:v1',userId,directory.id,project.id].join(':')} open={open} items={items} owner={owner} plan={plan.data} update={(suffix, body, method = 'PUT') =>
        save.mutate(() => api(path + suffix, method, body))} />
    })()}
    {view !== 'Settings' && view !== 'MCP' && !planning && !items.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Select New issue to add a ticket, sprint or epic.</p>}
    {params.has('layout') && !layout && <p role="alert">Invalid shared view. Showing the standard project list.</p>}
    {!!items.length && (view === 'List' || view === 'Board') && <IssueBrowser advanced={details.data.advanced} initial={layout} project={project.id} catalog={details.data.rules?.labels} names={details.data.rules?.names} colors={details.data.rules?.colors}
      self={owner?'owner':directory.people.find(m=>m.userId===userId)?.id}
      items={items} board={view==='Board'} busy={save.isPending} roster={roster} open={open}
      storageKey={['project-views','v1',userId,directory.id,project.id].join(':')}
      switchView={board=>setView(board?'Board':'List')}
      move={(item,status)=>save.mutate(()=>api(path+'/items/'+item.id,'PATCH',{status,revision:item.revision}))}
    />}
    {active && <IssueEditor images={!!details.data.images} items={items} advanced={details.data.advanced} following={details.data.following?.includes(active.id)}
      rules={details.data.rules} key={active.id} item={active} path={path} scope={scope} roster={roster} close={()=>open()}/>}
    {!active && params.has('issue') && <p role="alert">Item unavailable in this project. <Button variant="ghost" onClick={()=>open()}>Dismiss</Button></p>}
    {save.isError && <p role="alert">{save.error.message}</p>}
  </fieldset>
}
