import type { WorkflowSettings } from '../../../shared/schemas/workspace-tools'

export const lanePresets = {
  Standard: { todo:'To Do', in_progress:'In Progress', done:'Done' },
  Engineering: { todo:'Ready', in_progress:'In development', done:'Shipped' },
  Design: { todo:'Brief', in_progress:'In design', done:'Approved' },
  Support: { todo:'New', in_progress:'Investigating', done:'Resolved' },
} satisfies Record<string,WorkflowSettings['names']>

const groups = {
  Type: ['Bug','Feature','Improvement','Maintenance'],
  Area: ['Design','Frontend','Backend','Infrastructure','Documentation'],
  Attention: ['Blocked','Needs review','Security','Regression'],
}

const descriptions:Record<string,string>={
  Bug:'Something behaves incorrectly',Feature:'New product capability',Improvement:'Refine existing behavior',
  Maintenance:'Upkeep and technical debt',Design:'Interaction and visual design',Frontend:'Client application',
  Backend:'APIs and data services',Infrastructure:'Hosting, deployment and operations',Documentation:'Guides and reference material',
  Blocked:'Waiting on another decision or task','Needs review':'Ready for feedback',Security:'Access and data protection',
  Regression:'Previously working behavior broke',
}
export const starterLabels:WorkflowSettings['labels'] = Object.entries(groups).flatMap(([group,names])=>
  names.map(name=>({name,group,description:descriptions[name]})))

export function labelOptions(custom:WorkflowSettings['labels']=[]) {
  const names=new Set(custom.map(entry=>entry.name.toLowerCase()))
  return [...custom,...starterLabels.filter(entry=>!names.has(entry.name.toLowerCase()))]
}

export function parseLabels(input:string) {
  return [...new Set(input.split(',').map(value=>value.trim()).filter(Boolean))]
}
