import { issueNames,issueStatuses,type IssueStatus } from '../../../shared/schemas/issue-workflow'
import type { WorkflowSettings,StatusColor } from '../../../shared/schemas/workspace-tools'
import { taskStatuses } from '../../../shared/schemas/tasks'

export type LaneOption={id:string;base:IssueStatus;name:string;color?:StatusColor}
export function laneOptions(advanced?:boolean,rules?:{lanes?:WorkflowSettings['lanes'];names?:Partial<Record<IssueStatus,string>>;colors?:Partial<Record<IssueStatus,StatusColor>>}):LaneOption[]{
  return (advanced?issueStatuses:taskStatuses).flatMap(base=>[
    {id:base,base,name:rules?.names?.[base]??issueNames[base],color:rules?.colors?.[base]},
    ...rules?.lanes?.filter(l=>l.base===base)??[],
  ])
}

export function laneChange(option:LaneOption){
  return {status:option.base,lane:option.id===option.base?undefined:option.id}
}
