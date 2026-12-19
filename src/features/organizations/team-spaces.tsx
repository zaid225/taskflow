import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { useSpaces, useOrganizationApi } from './use-workspaces'
import type { Space } from '../../../shared/schemas/organizations'

export function TeamLinks({spaces,base,close}:{spaces:Space[];base:string;close:()=>void}){
  const [params]=useSearchParams()
  const active=params.get('project')??params.get('preview')
  return <li className="space-y-1 group-data-[collapsible=icon]:hidden">
    <h3 className="px-2 pt-2 text-xs font-medium text-muted-foreground">Your teams</h3>
    {spaces.map(s=><details key={s.id} open={active===s.id} className="text-[13px]">
      <summary className="cursor-pointer truncate rounded-md px-2 py-1.5 font-medium hover:bg-muted"><span className="mr-2 text-xs text-primary">{s.prefix}</span>{s.name}</summary>
      <div className="ml-4 grid border-l pl-2">
        {(s.editor?['Issues','Backlog','Cycles','Triage']:['Preview']).map(tab=>
          <Link key={tab} onClick={close} aria-current={active===s.id&&(params.get('teamView')??(s.editor?'Issues':'Preview'))===tab?'page':undefined}
            className="rounded-md px-2 py-1.5 hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground"
            to={base+(s.editor?'?project='+s.id+'&teamView='+tab:'?preview='+s.id)}>{tab}</Link>)}
      </div>
    </details>)}
  </li>
}

export function TeamPreview({org,user,id}:{org:string;user:string;id:string}){
  const api=useOrganizationApi()
  const spaces=useSpaces(org,user)
  const space=spaces.data?.find(s=>s.id===id)
  const query=useQuery({queryKey:['project-work',user,org,'preview',id],enabled:!!space,gcTime:0,retry:false,
    queryFn:()=>api<{number:number;title:string;status:string}[]>('/'+org+'/spaces/'+id+'/preview'),refetchInterval:15000})
  if(spaces.isError||query.isError)return <Button onClick={()=>void (spaces.isError?spaces:query).refetch()}>Retry preview</Button>
  if(!space&&!spaces.isPending)return <p>Team unavailable.</p>
  if(!space||query.isPending)return <p>Loading team…</p>
  return <section><h2 className="font-semibold">{space.name} · Read only</h2>
    {!query.data.length&&<p>No issues yet.</p>}
    {query.data.map(i=><div key={i.number} className="flex gap-3 border-b py-3 text-sm">
      <code>{space.prefix}-{i.number}</code><span className="flex-1 wrap-anywhere">{i.title}</span>{i.status.replaceAll('_',' ')}
    </div>)}</section>
}
