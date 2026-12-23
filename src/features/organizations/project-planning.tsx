import { localDateKey } from '@/features/tasks/data/calendar-dates'
import { planningPeriod } from './issue-tools'
import { SprintCapacity } from './sprint-capacity'
import { workload } from './issue-tools'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, GitBranch } from 'lucide-react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskSelect } from '@/features/tasks/components/task-fields'
import { StatusBadge } from '@/features/tasks/components/task-badges'
import { repositoryName, type PlanningData, type WorkItem } from '../../../shared/schemas/project-work'

type Props = {
  preferenceKey:string
  plan: PlanningData
  items: WorkItem[]
  owner: boolean
  open: (item:WorkItem)=>void
  update: (path: string, body: unknown, method?: string) => void
}

const issueList = z.array(z.object({
  number: z.number().int().positive(), title: z.string(), pull_request: z.unknown().optional(),
}))

async function github(name: string, suffix = '') {
  const repo = repositoryName.parse(name)
  const response = await fetch('https://api.github.com/repos/' + repo + suffix, {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error('GitHub unavailable')
  return response.json()
}

export function RepositoryPanel({ plan, owner, update }: Props) {
  const [input, setInput] = useState('')
  const [checking, setChecking] = useState(false)
  const [failed, setFailed] = useState(false)
  const [pulls,setPulls] = useState(false)
  const [filter,setFilter] = useState('')
  const repo = plan.repository
  const issues = useQuery({
    queryKey: ['public-github-issues', repo, pulls],
    enabled: !!repo,
    queryFn: async () => issueList.parse(await github(repo!, (pulls ? '/pulls' : '/issues')+'?state=open&per_page=50')).filter(i => pulls || !i.pull_request),
    staleTime: 60_000, retry: false,
  })
  const results = issues.data?.filter(i => ('#'+i.number+' '+i.title).toLowerCase().includes(filter.trim().toLowerCase()))
  return <section className="space-y-4 rounded-xl border bg-card p-4">
    <h3 className="flex items-center gap-2 font-semibold"><GitBranch className="size-4" />GitHub repository</h3>
    {!repo && <div className="grid gap-4 rounded-xl bg-muted/50 p-5 sm:grid-cols-2">
      <div><h4 className="font-medium">Plan from issues</h4><p className="mt-1 text-sm text-muted-foreground">Choose open issues from a public repository to add to this project’s backlog.</p></div>
      <div><h4 className="font-medium">Review pull requests</h4><p className="mt-1 text-sm text-muted-foreground">Search recent open pull requests and follow a link to review changes on GitHub.</p></div>
    </div>}
    {!repo && owner && <form className="flex flex-wrap items-end gap-3" onSubmit={async event => {
      event.preventDefault()
      setChecking(true)
      setFailed(false)
      try {
        const name = input.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/, '')
        const verified = z.object({full_name: repositoryName, private: z.literal(false)}).parse(await github(name))
        update('/repository', {repository: verified.full_name})
      } catch { setFailed(true) } finally { setChecking(false) }
    }}>
      <label className="grid flex-1 gap-2 text-sm">Public repository<Input placeholder="owner/repository" value={input} onChange={e=>setInput(e.target.value)} /></label>
      <Button disabled={checking || !input.trim()}>{checking ? 'Checking…' : 'Connect repository'}</Button>
      {failed && <p role="alert">Check the public repository name or try again after GitHub’s request limit resets.</p>}
    </form>}
    {!repo && !owner && <p>The workspace owner can connect a public repository.</p>}
    {repo && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href={'https://github.com/'+repo} target="_blank" rel="noreferrer" className="text-primary underline">{repo} ↗</a>
        {owner && <Button variant="outline" onClick={()=>update('/repository',{repository:null})}>Disconnect</Button>}
      </div>
      <p className="text-sm text-muted-foreground">Import open issues as backlog tickets. Imported titles are snapshots. GitHub issues stay open.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={pulls?'ghost':'secondary'} aria-pressed={!pulls} onClick={()=>setPulls(false)}>Issues</Button>
        <Button variant={pulls?'secondary':'ghost'} aria-pressed={pulls} onClick={()=>setPulls(true)}>Pull requests</Button>
        <Button variant="outline" disabled={issues.isFetching} onClick={()=>void issues.refetch()}>Refresh</Button>
        <a className="text-sm text-primary underline" target="_blank" rel="noreferrer" href={'https://github.com/'+repo+'/issues/new'}>New issue on GitHub ↗</a>
      </div>
      <label className="grid gap-2 text-sm">Search loaded results<Input type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Title or number"/></label>
      {issues.isLoading && <p role="status">Loading GitHub results…</p>}
      {issues.isError && <Button variant="outline" onClick={()=>void issues.refetch()}>Retry loading GitHub results</Button>}
      {issues.isSuccess && !results?.length && <p>No matches in the latest 50 open results.</p>}
      {results?.map(issue=>{
        if (pulls) return <a key={issue.number} className="block break-words border-t pt-3 text-sm hover:underline" target="_blank" rel="noreferrer"
          href={'https://github.com/'+repo+'/pull/'+issue.number}>#{issue.number} {issue.title} ↗</a>
        const source=repo+'/issues/'+issue.number
        const imported=plan.tickets.some(row=>row.source===source)
        return <div key={source} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <a className="text-sm hover:underline" target="_blank" rel="noreferrer" href={'https://github.com/'+source}>#{issue.number} {issue.title} <ExternalLink className="inline size-3" /></a>
          <Button size="sm" disabled={imported} onClick={()=>update('/issues',{repository:repo, number:issue.number,title:issue.title},'POST')}>{imported?'Imported':'Import ticket'}</Button>
        </div>
      })}
    </>}
  </section>
}

export function Backlog({ preferenceKey, items, plan, update, open }: Props) {
  const [group, setGroup] = useState<'sprint'|'epic'>('sprint')
  const tickets = items.filter(i=>i.kind==='ticket')
  const links = new Map(plan.tickets.map(t=>[t.ticket,t]))
  const parents = items.filter(i=>i.kind===group)
  const [period,setPeriod]=useState('All')
  const today=localDateKey(new Date())
  const filtering=group==='sprint' && period!=='All'
  const shown=filtering?parents.filter(p=>planningPeriod(p,today)===period):[...parents,null]
  return <section className="space-y-4">
    <div className="flex gap-2">{(['sprint','epic'] as const).map(field=>
      <Button key={field} variant={group===field?'secondary':'ghost'} aria-pressed={group===field} onClick={()=>setGroup(field)}>
        {field==='sprint'?'Sprints':'Epics'}
      </Button>)}</div>
    {group==='sprint' && <label className="flex items-center gap-2 text-sm">Cycle window
      <TaskSelect className="w-auto" value={period} onChange={e=>setPeriod(e.target.value)}>
        {['All','Current','Upcoming','Overdue','Unscheduled','Closed'].map(value=><option key={value}>{value}</option>)}
      </TaskSelect>
    </label>}
    {group==='sprint'&&plan.cycleHistory&&<details className="rounded-xl border bg-card p-3" open={period==='Closed'||undefined}>
      <summary className="control-focus cursor-pointer font-medium">Cycle history</summary>
      <p className="mt-2 text-sm text-muted-foreground">Latest 25 rollover closures. Totals are recorded when each cycle closes.</p>
      {!plan.cycleHistory.length&&<p className="mt-2 text-sm">No recorded closures yet.</p>}
      <ul className="divide-y">
        {plan.cycleHistory.map(closure=><li key={closure.id} className="space-y-1 py-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <strong className="wrap-anywhere">{closure.title}</strong>
            <time className="text-muted-foreground" dateTime={closure.closedAt}>{new Date(closure.closedAt).toLocaleDateString()}</time>
          </div>
          {closure.scope&&<p>{closure.scope.committed} committed · {closure.scope.committedPoints} planned points · {closure.scope.added} added · {closure.scope.removed} removed</p>}
          <p>{closure.completed} completed · {closure.moved} carried over · {closure.cancelled} cancelled</p>
          <p className="text-muted-foreground wrap-anywhere">{closure.completedPoints} points completed · {closure.movedPoints} points carried to {closure.targetTitle} · {closure.cancelledPoints} points cancelled</p>
        </li>)}
      </ul>
    </details>}
    {group==='sprint'&&plan.cycleTimeline&&<CycleTimeline items={items} timeline={plan.cycleTimeline} open={open}/>}
    {!shown.length && <p role="status">No sprints in this window.</p>}
    {shown.map(parent=>{
      const rows = tickets.filter(t=>(links.get(t.id)?.[group]??null)===(parent?.id??null))
      const load = workload(rows)
      const done = rows.filter(t=>t.status==='done').length
      const scope=parent?plan.cycleScopes?.[parent.id]:undefined
      return <section key={parent?.id??'unplanned'} className="overflow-hidden rounded-xl border bg-card">
        <header className="flex flex-wrap items-center gap-3 bg-muted px-4 py-3">
          <h3 className="font-semibold">{parent ? <button className="control-focus hover:underline" onClick={()=>open(parent)}>{parent.title}</button> : (group==='sprint'?'Backlog':'Without an epic')}</h3>
          {parent && group==='sprint' && <span className="text-xs text-muted-foreground">{planningPeriod(parent,today)}</span>}
          {parent?.startDate && <span className="text-xs">Starts {parent.startDate}</span>}
          {parent?.dueDate && <span className="text-xs">Due {parent.dueDate}</span>}
          {parent && <StatusBadge status={parent.status}/>}
          <span className="ml-auto text-xs">{done} of {rows.length} done · {rows.reduce((total,row)=>total+(row.points??0),0)} pts</span>
          {!!rows.length && <progress className="h-2 w-24 accent-primary" aria-label="Completed tickets" value={done} max={rows.length}/>}
        </header>
        {parent&&group==='sprint'&&plan.cycleScopes&&parent.status==='todo'&&
          <div className="px-4 pt-2"><Button variant="outline" size="sm" onClick={()=>{
            if(window.confirm('Start this cycle and record its current issue assignments as the commitment?'))
              update('/items/'+parent.id,{status:'in_progress',revision:parent.revision},'PATCH')
          }}>Start cycle</Button></div>}
        {parent&&group==='sprint'&&plan.cycleScopes&&parent.status==='in_progress'&&
          <p className="px-4 py-2 text-xs text-muted-foreground">{scope?
            scope.committed+' committed · '+scope.committedPoints+' planned points · '+scope.added+' added · '+scope.removed+' removed':
            'No start commitment was recorded for this cycle.'}</p>}
        {rows.length>done && <p className="px-4 py-2 text-xs text-muted-foreground">
          Remaining · {load.points} points · {load.unestimated} unestimated · {load.unassigned} unassigned
        </p>}
        {parent && group==='sprint' && <SprintCapacity storageKey={preferenceKey+':'+parent.id}
          points={rows.reduce((sum,row)=>sum+(row.points??0),0)} unestimated={rows.filter(row=>row.points==null).length}/>}
        {parent && group==='sprint' && rows.length>done && <SprintMove
          source={parent} rows={rows.filter(row=>row.status!=='done'&&row.status!=='cancelled')}
          targets={parents.filter(p=>p.id!==parent.id && p.status!=='done'&&p.status!=='cancelled')} update={update}/>}
        {!rows.length && <p className="p-4 text-sm text-muted-foreground">No tickets here yet.</p>}
        {rows.map(t=>{
          const link = links.get(t.id)
          return <div key={t.id} className="flex flex-wrap items-center gap-3 border-t p-4">
            <span className="min-w-36 flex-1 break-words text-sm font-medium"><button className="control-focus text-left hover:underline" onClick={()=>open(t)}>{t.title}</button> {link?.source &&
              <a href={'https://github.com/'+link.source} target="_blank" rel="noreferrer" aria-label="Open source issue"><ExternalLink className="inline size-4 text-primary"/></a>}</span>
            <StatusBadge status={t.status}/>
            {(['sprint','epic'] as const).map(field=><label key={field} className="grid min-w-0 gap-1 text-xs capitalize">{field}
              <TaskSelect className="max-w-44" aria-label={field+' for '+t.title} value={link?.[field]??''}
                onChange={e=>update('/assignment',{ticket:t.id,field,target:e.target.value||null})}>
                <option value="">{field==='sprint'?'Backlog':'No epic'}</option>
                {items.filter(i=>i.kind===field).map(i=><option key={i.id} value={i.id}>{i.title}</option>)}
              </TaskSelect></label>)}
          </div>
        })}
      </section>
    })}
  </section>
}

function CycleTimeline({items,timeline,open}:Pick<Props,'items'|'open'> & {timeline:NonNullable<PlanningData['cycleTimeline']>}){
  const [cycle,setCycle]=useState('')
  const byId=new Map(items.map(item=>[item.id,item]))
  const cycles=items.filter(item=>item.kind==='sprint')
  const selected=cycles.some(item=>item.id===cycle)?cycle:''
  const rows=timeline.filter(event=>!selected||event.fromCycle===selected||event.toCycle===selected)
  function name(id:string|null){
    return id?byId.get(id)?.title??'Unavailable cycle':'Backlog'
  }
  return <details className="rounded-xl border bg-card p-3">
    <summary className="control-focus cursor-pointer font-medium">Cycle scope timeline</summary>
    <p className="mt-2 text-sm text-muted-foreground">Filter the latest 50 assignment changes and rollovers.</p>
    <label className="my-2 flex flex-wrap items-center gap-2 text-sm">Cycle
      <TaskSelect className="w-auto max-w-full" value={selected} onChange={event=>setCycle(event.target.value)}>
        <option value="">All cycles</option>
        {cycles.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </TaskSelect>
    </label>
    {!rows.length&&<p className="text-sm">No recorded changes in these results.</p>}
    <ul className="divide-y">
      {rows.map(event=>{
        const issue=byId.get(event.ticket)
        const action=event.rollover?'Rolled over':event.fromCycle&&event.toCycle?'Moved':event.toCycle?'Added':'Removed'
        return <li key={event.id} className="space-y-1 break-words py-2 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            {issue?<button className="control-focus text-left font-medium hover:underline" onClick={()=>open(issue)}>{event.title}</button>:<strong>{event.title}</strong>}
            <time className="text-muted-foreground" dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>
          </div>
          <p className="text-muted-foreground">{action} · {name(event.fromCycle)} → {name(event.toCycle)}</p>
        </li>
      })}
    </ul>
  </details>
}

function SprintMove({source,rows,targets,update}:Pick<Props,'update'> & {
  source:WorkItem;rows:WorkItem[];targets:WorkItem[]
}) {
  const [target,setTarget]=useState('')
  const destination=targets.find(item=>item.id===target)
  if(!targets.length||!rows.length) return null
  const batch=rows.slice(0,80)
  return <details className="border-b px-4 py-2 text-sm">
    <summary className="control-focus cursor-pointer text-primary">Move unfinished tickets</summary>
    <div className="mt-3 flex flex-wrap items-end gap-2">
      <label className="grid min-w-0 gap-1">Destination sprint
        <TaskSelect value={destination?.id??''} onChange={e=>setTarget(e.target.value)}>
          <option value="">Choose sprint</option>
          {targets.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}
        </TaskSelect>
      </label>
      <Button size="sm" disabled={!destination} onClick={()=>{
        if(destination && window.confirm('Move '+batch.length+' unfinished tickets to '+destination.title+'?')){
          update('/rollover',{source:source.id,target,tickets:batch.map(t=>t.id)})
        }
      }}>Move {batch.length} tickets</Button>
      {source.status!=='done' && source.status!=='cancelled' && rows.length<=80 &&
        <Button variant="outline" size="sm" disabled={!destination} onClick={()=>{
          if(destination && window.confirm('Close '+source.title+' and move all '+rows.length+' unfinished tickets to '+destination.title+'?')){
            update('/rollover',{source:source.id,target,tickets:rows.map(t=>t.id),closeRevision:source.revision})
          }
        }}>Close cycle and roll over</Button>}
    </div>
    <p className="mt-2 text-xs text-muted-foreground">{rows.length>80?'First 80 only. ':''}Completed tickets stay in this sprint. Epic assignments stay unchanged.</p>
    <ul className="my-2 max-h-32 overflow-auto text-xs">{batch.map(t=><li key={t.id} className="wrap-anywhere">{t.title}</li>)}</ul>
  </details>
}
