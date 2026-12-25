import type { ProjectView, ViewUpdate } from '../../../shared/schemas/project-view'
import { WorkspaceGettingStarted } from './workspace-getting-started'
import { matchRoute } from '../../../shared/schemas/workspace-tools'
import { ProjectSchedules } from './project-schedules'
import { GithubConnection } from './github-connection'
import { ProjectRecords } from './project-records'
import { IssueTemplate } from './issue-template'
import { GithubReviews, GithubReviewSetup } from './github-reviews'
import { LabelPicker } from './label-picker'
import { issueHref, similarItem } from './issue-tools'
import { SettingsPanel, WorkspaceLogo } from './workspace-settings'
import { Backlog, RepositoryPanel } from './project-planning'
import type { PlanningData } from '../../../shared/schemas/project-work'
import { PagedIssues } from './paged-issues'
import { InboxContext } from './use-inbox'
import { useContext, useEffect, useRef, useState } from 'react'
import { WorkspaceRules } from './workspace-rules'
import { defaults,decodeView,type SharedView } from './issue-views'
import { issueNames as stageNames } from '../../../shared/schemas/issue-workflow'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { IssueBrowser } from './issue-browser'
import { IssueEditor } from './issue-editor'
import { toast } from 'sonner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Ellipsis, Columns3, GitBranch, ListTree, Plug, Settings, List, Plus } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { TaskSelect, TaskTextarea } from '@/features/tasks/components/task-fields'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import { statusLabels } from '@/features/tasks/data/task-order'
import { taskStatuses, type TaskStatus } from '../../../shared/schemas/tasks'
import { workKinds, type OrgProject, type ProjectContents, type WorkItem } from '../../../shared/schemas/project-work'
import type { Directory } from '../../../shared/schemas/organizations'
import { isTemporaryWorkspaceError, remembered, useProjects, type useOrganizationApi } from './use-workspaces'

type Props = { directory: Directory; userId: string; api: ReturnType<typeof useOrganizationApi> }

const projectViews = ['List','Board','Backlog','Updates','GitHub','MCP','Settings'] as const
type ProjectViewName = typeof projectViews[number]


type IssueMove = {
  id:string
  revision:number
  status:WorkItem['status']
  lane?:string
}

function moveIssue(items:WorkItem[],change:IssueMove,confirmed:boolean) {
  return items.map(item=>item.id===change.id && item.revision===change.revision ? {
    ...item,
    status:change.status,
    lane:change.lane??null,
    duplicateOf:change.status==='cancelled'?item.duplicateOf:null,
    revision:item.revision+Number(confirmed),
  } : item)
}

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

function ProjectOptions({projects}:{projects:OrgProject[]}){
  const teams=projects.filter(project=>project.team)
  const other=projects.filter(project=>!project.team)
  return <>
    {!!teams.length&&<optgroup label="Teams">{teams.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</optgroup>}
    {!!other.length&&<optgroup label="Projects">{other.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</optgroup>}
  </>
}

export function ProjectWorkspace(props: Props) {
  const { directory, userId, api } = props
  const [params, setParams] = useSearchParams()
  const org = directory.id
  const cache = useQueryClient()
  const list = useProjects(org)
  const listRefreshFailed = list.isRefetchError && isTemporaryWorkspaceError(list.error)
  const projects = list.isSuccess || listRefreshFailed ? list.data ?? [] : []
  const preference = 'taskflow:workspace:v1:' + userId
  const preferredProject = remembered(preference + ':' + org)
  const selected = params.get('project') ?? projects.find(p => p.id === preferredProject)?.id ?? projects.find(p => p.id === org)?.id ?? projects[0]?.id
  const project = projects.find(p => p.id === selected)
  useEffect(() => {
    if (!project) return
    try {
      sessionStorage.setItem(preference, org)
      sessionStorage.setItem(preference + ':' + org, project.id)
    } catch { /* Direct links still work without browser storage. */ }
  }, [org, preference, project])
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
  if (list.isError && !listRefreshFailed) return <Button variant="outline" onClick={() => void list.refetch()}>Retry loading projects</Button>
  if (list.isPending) return <p role="status">Loading projects…</p>
  return <section className="space-y-5">
    {listRefreshFailed && <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
      Could not refresh the project list. <Button size="sm" variant="outline" disabled={list.isFetching} onClick={()=>void list.refetch()}>Retry project list</Button>
    </div>}
    {!project && <div className="flex flex-wrap items-end gap-3">
      {projects.length > 0 && <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-muted-foreground">Team or project
        <TaskSelect className="max-w-sm text-foreground" value="" onChange={e => setParams({ project: e.target.value })}>
          <option value="">Choose a team or project</option>
          <ProjectOptions projects={projects}/>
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
    {!project && <div className="space-y-2 rounded-lg border border-dashed p-4 text-sm">
      <p role="status">{params.has('project')?'This team or project is unavailable.':projects.length?'Choose a team or project to open its issues.':'You have no accessible projects in this workspace.'}</p>
      <p className="text-muted-foreground">{projects.length?'Choose a team or project from the list above.':'Ask a workspace owner to grant you access.'}</p>
    </div>}
    {project && params.get("browse")==="issues" && <PagedIssues key={userId+org+project.id} org={org} user={userId} project={project} api={api} open={issue=>setParams(issue?{project:project.id,issue}:{project:project.id})}/>}
    {project && params.get('shared') && params.get('browse')!=='issues' &&
      <SharedProjectView key={userId+':'+project.id+':'+params.get('shared')} {...props} project={project} projects={projects}
        viewId={params.get('shared')!} close={()=>setParams({project:project.id})}/>}
    {project && !params.get('shared') && params.get("browse")!=="issues" && <ProjectPanel key={userId+':'+project.id+':'+params.get('teamView')+':'+(params.get('layout')??'')} {...props} project={project} projects={projects} />}
  </section>
}

function SharedProjectView({viewId,close,...props}:Props & {project:OrgProject;projects:OrgProject[];viewId:string;close:()=>void}){
  const {api,directory,userId,project}=props
  const query=useQuery({queryKey:['project-work',userId,directory.id,project.id,'shared',viewId],
    queryFn:()=>api<ProjectView>('/'+directory.id+'/projects/'+project.id+'/views/'+encodeURIComponent(viewId)),
    retry:false,gcTime:0,refetchInterval:30000})
  if(query.isPending)return <p role="status">Opening shared view…</p>
  if(query.isError)return <div role="alert" className="space-y-2">
    <p>This shared view is unavailable.</p>
    <div className="flex gap-2"><Button onClick={close}>Open project</Button>
      <Button variant="outline" onClick={()=>void query.refetch()}>Retry view</Button></div>
  </div>
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="min-w-0 font-medium wrap-anywhere">{query.data.name}</h2>
      <Button variant="ghost" size="sm" onClick={close}>Exit shared view</Button>
    </div>
    <ProjectPanel {...props} sharedView={query.data}/>
  </>
}

function ProjectPanel({ project, projects, api, directory, userId, sharedView }: Props & { project: OrgProject; projects: OrgProject[]; sharedView?:ProjectView }) {
  const cache = useQueryClient()
  const channel = useContext(InboxContext)
  const live = channel.live && channel.scope === userId + ':' + directory.id
  const pollInterval = live ? 60_000 : 15_000
  const scope = ['project-work', userId, directory.id]
  const path = '/' + directory.id + '/projects/' + project.id
  const grant=useMutation({gcTime:0,mutationFn:async()=>{
    const token=await api<string>(path+'/mcp/grant','POST',{allowProjectRead:true})
    await navigator.clipboard.writeText(token)
  },onSuccess:()=>toast.success('Read token copied. Expires in 15 minutes.'),
    onError:()=>toast.error('Could not issue or copy a project token. Check server settings and clipboard access.')})
  const mcpUrl = window.location.origin + '/api/v1/organizations' + path + '/mcp'
  const projectKey = [...scope, project.id]
  const details = useQuery({
    queryKey: projectKey,
    queryFn: async ({signal}) => {
      try {
        return await api<ProjectContents>(path)
      } catch (error) {
        if (!signal.aborted && !isTemporaryWorkspaceError(error)) cache.setQueryData(projectKey,null)
        throw error
      }
    },
    retry: false, gcTime: 0, refetchInterval: pollInterval,
  })
  const [viewRevision,setViewRevision]=useState(sharedView?.revision)
  const [kind, setKind] = useState<WorkItem['kind']>('ticket')
  const [title, setTitle] = useState('')
  const [id, setId] = useState(() => crypto.randomUUID())
  const [params, setParams] = useSearchParams()
  const tab=params.get('teamView')
  const location=useLocation()
  const navigate=useNavigate()
  const [layout] = useState<SharedView|null>(()=>sharedView?.layout??decodeView(params.get('layout'))??(tab?{
    version:1,board:false,grouped:true,filters:{...defaults,kind:'ticket',status:tab==='Backlog'?'backlog':'',assignee:tab==='Triage'?'none':''}
  }:null))
  const requestedView = projectViews.find(name=>name===params.get('panel'))
  const view = requestedView ?? (params.get('updates')==='initiatives'?'Updates':params.has('github')?'GitHub':tab==='Cycles'?'Backlog':(layout?.board||params.get('board')==='1')?'Board':'List')
  function setView(name:ProjectViewName) {
    if(name===view) return
    const next = new URLSearchParams(params)
    next.set('project',project.id)
    next.set('panel',name)
    next.delete('board')
    if(name!=='Updates') next.delete('updates')
    if(name!=='GitHub') next.delete('github')
    setParams(next)
  }
  const [description,setDescription]=useState('')
  const [labels,setLabels]=useState<string[]>([])
  const [creatingIssue, setCreatingIssue] = useState(()=>params.get('new')==='issue')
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
    enabled: planning, retry: false, gcTime: 0, refetchInterval: pollInterval,
  })
  const owner = directory.ownerId === userId
  const save = useMutation({ mutationFn: (work: () => Promise<void>) => work(), onSettled: () => cache.invalidateQueries({ queryKey: scope }) })
  const moveLock=useRef(false)
  const move=useMutation({
    networkMode:'always',
    mutationFn:({id,...input}:IssueMove)=>api(path+'/items/'+id,'PATCH',input),
    onSuccess:async(_,change)=>{
      // Cancel a read that may contain the pre-move version before updating the cache.
      await cache.cancelQueries({queryKey:projectKey,exact:true})
      cache.setQueryData<ProjectContents>(projectKey,current=>current&&{
        ...current,items:moveIssue(current.items,change,true),
      })
    },
    onError:error=>toast.error(error.message),
    onSettled:()=>{void cache.invalidateQueries({queryKey:scope})},
  })
  function changeStatus(item:WorkItem,status:WorkItem['status'],lane?:string) {
    if(moveLock.current||save.isPending||(item.status===status&&(item.lane??undefined)===lane))return
    moveLock.current=true
    void move.mutateAsync({id:item.id,revision:item.revision,status,lane})
      .catch(()=>{}).finally(()=>{moveLock.current=false})
  }
  const refreshFailed = details.isRefetchError && !!details.data && isTemporaryWorkspaceError(details.error)
  if (details.isError && !refreshFailed) return <Button variant="outline" onClick={() => void details.refetch()}>Project unavailable · Retry</Button>
  if (!details.data) return <p role="status">Loading project…</p>
  const items = details.data.items
  const visibleItems = move.isPending && move.variables ? moveIssue(items,move.variables,false) : items
  const roster = new Map<string,string>([['owner',owner?'You (owner)':'Project owner']])
  for (const m of directory.people) {
    if (details.data.members.includes(m.id)) roster.set(m.id,m.userId===userId?'You':m.userId)
  }
  const route=kind==='ticket'?matchRoute(details.data.rules?.routes,title,labels):undefined
  const target=route&&projects.find(p=>p.id===route.destination&&p.team)
  const similar = !route && similarItem(items,kind,title)
  const active = items.find(i=>i.id===params.get('issue'))
  function open(item?:WorkItem,full=false) {
    const returnTo=location.state?.returnTo
    const prefix='/organizations/'+directory.id+'?'
    if(!item&&active&&typeof returnTo==='string'&&returnTo.startsWith(prefix)&&
      new URLSearchParams(returnTo.slice(prefix.length)).get('view')==='work'){
      void navigate(returnTo,{replace:true,state:{focusIssue:active.id}})
      return
    }
    const next = new URLSearchParams(params)
    next.set('project',project.id)
    if(full)next.set('full','1')
    else next.delete('full')
    if (item) next.set('issue',item.id)
    else next.delete('issue')
    setParams(next,{replace:true,state:item&&item.id===active?.id?location.state:undefined})
  }
  return <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
    {refreshFailed && <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
      Could not refresh issues. Showing the last loaded version. <Button size="sm" variant="outline" disabled={details.isFetching} onClick={()=>void details.refetch()}>Retry issues</Button>
    </div>}
    <div className="flex flex-wrap items-center gap-3 border-b pb-3">
      <WorkspaceLogo name={project.name} path={path}/>
      <span className="text-xs text-muted-foreground">{details.data.team?'Team':'Project'}</span>
      <TaskSelect aria-label="Active project" className="max-w-64 flex-1 border-transparent text-lg font-semibold md:text-lg"
        value={project.id} onChange={e=>setParams(e.target.value==='new'?{project:project.id,new:'project'}:{project:e.target.value,...(creatingIssue?{new:'issue'}:{})})}>
        <ProjectOptions projects={projects}/>
        {owner && <option value="new">+ Create project</option>}
      </TaskSelect>
      <StatusControl label="Project status" status={project.status} onChange={owner ? status => save.mutate(() => api(path, 'PATCH', { status })) : undefined} />
      {workView && <Button ref={trigger} className="ml-auto" aria-expanded={creatingIssue} onClick={()=>setCreatingIssue(!creatingIssue)}>
        <Plus/>{creatingIssue?'Hide form':'New issue'}
      </Button>}
    </div>
    {view==='List' && (!tab||tab==='Issues') && !creatingIssue && !active && !items.some(item=>item.kind==='ticket') &&
      <WorkspaceGettingStarted userId={userId} org={directory.id} project={project.id}
        owner={owner} team={!!details.data.team} onCreate={()=>setCreatingIssue(true)}/>}
    <nav aria-label="Project views" className="flex flex-wrap items-center gap-1">
      {details.data.team && <TaskSelect className="w-auto text-sm" aria-label="Team view" value={tab??'Issues'}
        onChange={e=>setParams({project:project.id,teamView:e.target.value})}>
        <option>Issues</option><option>Backlog</option><option>Cycles</option><option>Triage</option>
      </TaskSelect>}
      {([['List', List], ['Board', Columns3], ['Backlog', ListTree]] as const).map(([name, Icon]) =>
        <Button key={name} size="sm" variant={view === name ? 'secondary' : 'ghost'} aria-pressed={view === name}
          onClick={() => {
            if(details.data.team && name==='Backlog' && tab!=='Cycles')setParams({project:project.id,teamView:'Cycles'})
            else if(details.data.team && tab==='Cycles' && name!=='Backlog')setParams({project:project.id,teamView:'Issues',...(name==='Board'?{board:'1'}:{})})
            else setView(name)
          }}><Icon />{details.data.team && name==='Backlog'?'Sprint planning':name}</Button>)}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant={workView?'ghost':'secondary'} size="sm" aria-label="More project tools"><Ellipsis/>{workView?'More':view}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={()=>setParams({project:project.id,browse:'issues'})}><List/>Browse issues by page</DropdownMenuItem>
          {details.data.views && <DropdownMenuItem onSelect={()=>setView('Updates')}><List/>Project updates</DropdownMenuItem>}
          {([['GitHub', GitBranch], ['MCP', Plug], ['Settings', Settings]] as const).map(([name,Icon])=>
            <DropdownMenuItem key={name} onSelect={()=>setView(name)}><Icon/>{name}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
    {view==='Updates' && details.data.views && <ProjectRecords key={path} initialKind={params.get('updates')==='initiatives'?'Initiative':'Release'} owner={owner} roster={roster} path={path} scope={scope} items={items} open={open}/>}
    {view==='Settings' && owner && details.data.schedules && <ProjectSchedules key={path} path={path} scope={scope}/>}
    {view==='Settings' && details.data.team && owner && <Link className="inline-flex rounded text-sm font-medium text-primary underline" to={'?view=people&team='+project.id}>Manage team access</Link>}
    {view==='Settings' && details.data.manageRules && <WorkspaceRules org={directory.id} userId={userId} team={project.id} destinations={owner?projects.filter(p=>p.team&&p.id!==project.id):undefined}/>}
    {view==='Settings' && details.data.team && !details.data.manageRules && <p className="text-sm text-muted-foreground">Ask the workspace owner or a workflow manager to change team settings.</p>}
    {view === 'Settings' && !details.data.team && <SettingsPanel path={path} name={project.name} owner={owner}/>}
    {view === 'Settings' && owner && !details.data.team && directory.people.length > 0 && <details><summary className="cursor-pointer text-sm font-medium">Manage project editors</summary>
      {directory.people.map(m => <label key={m.id} className="flex gap-2 py-2 text-sm">
        <input type="checkbox" checked={details.data.members.includes(m.id)} onChange={e => {
          const grant = e.target.checked
          save.mutate(() => api(path + '/members', 'PUT', { member: m.id, grant }))
        }} />{m.userId}</label>)}</details>}
    {view === 'MCP' && <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
      <h3 className="text-base font-semibold">Connect an MCP client</h3>
      <p>Use Streamable HTTP to search issues, inspect dependencies and review the project plan. This endpoint is read-only.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input readOnly aria-label="Project MCP URL" className="min-w-0 flex-1" value={mcpUrl} onFocus={event=>event.currentTarget.select()}/>
        <Button variant="outline" onClick={async()=>{
          try { await navigator.clipboard.writeText(mcpUrl); toast.success('MCP URL copied') }
          catch { toast.error('Select and copy the URL manually.') }
        }}>Copy URL</Button>
      </div>
      <p className="text-muted-foreground">Only connect trusted clients. A bearer token can read this project for 15 minutes while your session stays active. Clear the clipboard after use.</p>
      <Button disabled={grant.isPending} onClick={()=>{
        if(window.confirm('Copy a temporary read token for '+project.name+' to your clipboard?'))grant.mutate()
      }}>{grant.isPending?'Authorizing…':'Copy temporary read token'}</Button>
      <h4 className="font-medium">Local setup · stdio</h4>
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
      if(save.isPending || (route&&!target))return
      save.mutate(async () => {
        await api(path + '/items', 'POST', { id, kind, title, expectedTeam:target?.id, ...(tab==='Backlog'&&kind==='ticket'&&details.data.advanced?{backlog:true}:{}), ...(description.trim()?{description}:{}), ...(labels.length?{labels}:{}) })
        setDescription('')
        setLabels([])
        if(target){
          toast.success('Issue routed to '+target.name)
          setParams({project:target.id,issue:id})
        }else toast.success(kind[0].toUpperCase()+kind.slice(1)+' created')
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
      <Button className="h-10" disabled={save.isPending||title.trim().length < 3||!!route&&!target}><Plus />{target?'Route to '+target.name:'Add '+kind}</Button>
      {route&&<p role="status" className="w-full break-words rounded-lg bg-accent p-2 text-sm text-accent-foreground">
        {target?<>Matched {route.field} “{route.value}”. The entire issue will be shared with <strong>{target.name}</strong> under its access settings.</>:'Destination unavailable. Refresh to check team access.'}
      </p>}
      <details className="w-full space-y-2 text-sm">
        <summary className="control-focus cursor-pointer font-medium">Description and templates</summary>
        {!description && <IssueTemplate rules={details.data.rules} apply={body=>{setDescription(body);setId(crypto.randomUUID())}}/>}
        <label>Description<TaskTextarea rows={6} placeholder="Describe the work…" maxLength={2000} value={description}
          onChange={e=>{setDescription(e.target.value);setId(crypto.randomUUID())}}/></label>
      </details>
      <details className="w-full">
        <summary className="control-focus cursor-pointer rounded text-sm font-medium">Labels · {labels.length ? labels.join(', '):'Add labels'}</summary>
        <div className="mt-2 max-w-sm"><LabelPicker catalog={details.data.rules?.labels} selected={labels}
          change={next=>{setLabels(next);setId(crypto.randomUUID())}}/></div>
      </details>
      {similar && <p role="status" className="w-full text-sm">A {kind} with this title already exists. <button type="button" className="control-focus text-primary underline" onClick={()=>open(similar)}>Review existing {kind}</button></p>}
    </form>}
    {view==='GitHub' && details.data.githubSlug && <GithubConnection owner={owner} sources={plan.data?.tickets.flatMap(t=>t.source?[t.source]:[])??[]} key={path} path={path+'/github'} slug={details.data.githubSlug} result={params.get('github')}/>}
    {view==='GitHub' && owner && !details.data.githubSlug && !details.data.reviews && <GithubReviewSetup project={project.id}/>}
    {view==='GitHub' && details.data.reviews && <GithubReviews key={path} path={path}/>}
    {planning && plan.isPending && <p role="status">Loading project plan…</p>}
    {planning && plan.isError && <Button variant="outline" onClick={() => void plan.refetch()}>Planning unavailable · Retry</Button>}
    {planning && plan.isSuccess && (() => {
      const Panel = view === 'GitHub' ? RepositoryPanel : Backlog
      return <Panel preferenceKey={['taskflow:capacity:v1',userId,directory.id,project.id].join(':')} open={open} items={items} owner={owner} plan={plan.data} update={(suffix, body, method = 'PUT') =>
        save.mutate(() => api(path + suffix, method, body))} />
    })()}
    {view !== 'Settings' && view !== 'MCP' && !planning && !(view==='List' && details.data.contributions?.length) && !items.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Select New issue to add a ticket, sprint or epic.</p>}
    {params.has('layout') && !layout && <p role="alert">Invalid shared view. Showing the standard project list.</p>}
    {view==='List' && !!details.data.contributions?.length && <section className="overflow-hidden rounded-xl border text-sm">
      <h3 className="bg-muted px-4 py-2 font-medium">Linked team issues · {details.data.contributions.length}</h3>
      {details.data.contributions.map(row=><Link key={row.id} to={'?project='+row.team+'&issue='+row.id+'&full=1'}
        className="flex flex-wrap items-center gap-2 border-t px-4 py-3 hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="text-muted-foreground">{row.name} · {row.key}</span>
        <span className="min-w-32 flex-1 wrap-anywhere font-medium">{row.title}</span>
        <span className="text-xs">{stageNames[row.status]}</span>
      </Link>)}
    </section>}
    {(view === 'Board' || (view === 'List' && (!!items.length || !!sharedView))) && <IssueBrowser lanes={details.data.rules?.lanes} triage={!!details.data.team && tab==='Triage'} shared={details.data.views}
      publish={owner && details.data.views ? input=>save.mutate(()=>api(path+'/views','POST',input)):undefined}
      editShared={owner && details.data.editViews && !sharedView ? id=>setParams({project:project.id,shared:id}):undefined}
      sharedEdit={owner && sharedView && viewRevision!==undefined ? {
        name:sharedView.name,
        stale:sharedView.revision!==viewRevision && !save.isPending,
        save:input=>save.mutate(async()=>{
          const updated=await api<ProjectView>(path+'/views/'+sharedView.id,'PATCH',{...input,revision:viewRevision} satisfies ViewUpdate)
          setViewRevision(updated.revision)
          cache.setQueryData([...scope,project.id,'shared',sharedView.id],updated)
          toast.success('Shared view updated')
        }),
      }:undefined}
      removeShared={owner && details.data.views ? id=>save.mutate(()=>api(path+'/views/'+id,'DELETE')):undefined}
      advanced={details.data.advanced} initial={layout} project={project.id} catalog={details.data.rules?.labels} names={details.data.rules?.names} colors={details.data.rules?.colors}
      self={owner?'owner':directory.people.find(m=>m.userId===userId)?.id}
      items={visibleItems} board={view==='Board'} busy={save.isPending||move.isPending} roster={roster} open={open}
      storageKey={['project-views','v1',userId,directory.id,project.id].join(':')}
      switchView={board=>setView(board?'Board':'List')}
      apply={(input,done)=>save.mutate(()=>api(path+'/items','PATCH',input),{onSuccess:()=>{
        done()
        toast.success(input.items.length===1?'Ticket updated':'Updated '+input.items.length+' tickets')
      }})}
      move={changeStatus}
    />}
    {active && <IssueEditor targets={owner && details.data.team?projects.filter(p=>!p.team):undefined} full={params.get('full')==='1'} expand={()=>open(active,params.get('full')!=='1')} images={!!details.data.images} items={items} advanced={details.data.advanced} following={details.data.following?.includes(active.id)}
      rules={details.data.rules} key={active.id} item={active} projectName={project.name}
      issueHref={issueHref(directory.id,project.id,active.id,true)}
      path={path} scope={scope} roster={roster} close={()=>open()}/>}
    {!active && params.has('issue') && !refreshFailed && <p role="alert">Item unavailable in this project. <Button variant="ghost" onClick={()=>open()}>Dismiss</Button></p>}
    {save.isError && <p role="alert">{save.error.message}</p>}
    {move.isError && <p role="alert">{move.error.message}</p>}
  </fieldset>
}
