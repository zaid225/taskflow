import { ArrowDown } from 'lucide-react'
import { issueNames } from '../../../shared/schemas/issue-workflow'
import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'
import { type dependencyTrace, reference } from './issue-tools'

export function DependencyMap({trace,title,rules}:{
  trace:ReturnType<typeof dependencyTrace>
  title:string
  rules?:WorkflowSettings
}){
  function section(label:string,rows:typeof trace.upstream){
    return <div>
      <h4 className="font-medium">{label} · {rows.length}</h4>
      <ul className="ml-1 max-h-48 overflow-auto border-l pl-3">
        {rows.map(({id,item,depth})=><li key={id} className="py-1 wrap-anywhere">
          {item ? <>
            <span className="text-muted-foreground">{reference(id,item.issueNumber,item.issueKey)} · </span>{item.title}
            <div className="text-xs text-muted-foreground">{depth===1?'Direct':depth+' steps away'} · {rules?.lanes?.find(l=>l.id===item.lane)?.name??rules?.names[item.status]??issueNames[item.status]}</div>
          </>:'Unavailable issue'}
        </li>)}
      </ul>
    </div>
  }
  if(!trace.upstream.length&&!trace.downstream.length)return null
  return <details className="rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Dependency map</summary>
    <div className="mt-3 grid gap-2">
      <p className="text-xs text-muted-foreground">Includes blocker links and sub-issues. Parents depend on their children. Choices that would form a cycle are disabled.</p>
      {section('Prerequisites',trace.upstream)}
      <ArrowDown className="size-4 text-muted-foreground"/>
      <div className="rounded-md bg-accent p-2 text-accent-foreground wrap-anywhere">{title}</div>
      <ArrowDown className="size-4 text-muted-foreground"/>
      {section('Dependent issues',trace.downstream)}
      {trace.downstream.length>0&&<p className="text-xs text-muted-foreground">Dependent issues cannot be prerequisites here because that would create a cycle.</p>}
    </div>
  </details>
}
