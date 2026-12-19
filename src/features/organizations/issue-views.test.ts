// @vitest-environment jsdom
import { expect, it } from 'vitest'
import type { WorkItem } from '../../../shared/schemas/project-work'
import {workflowSettings,defaultSettings,matchingPriority} from '../../../shared/schemas/workspace-tools'
import { dependencyTrace, hierarchy, branchName, reference, similarItem, workload } from './issue-tools'
import { invoiceCsv } from './invoice-export'
import { boardGroups, issueTree, defaults, visibleItems, readViews, decodeView, viewLink } from './issue-views'

it('combines labels, assignment and priority and sorts undated work last',()=>{
  const base:WorkItem = {id:crypto.randomUUID(),title:'Research',kind:'ticket',status:'todo',priority:'high',
    assignee:'owner',startDate:null,dueDate:null,description:'',labels:['UX'],revision:1,points:null}
  const dated = {...base,id:crypto.randomUUID(),dueDate:'2026-09-01'}
  expect(visibleItems([base,dated,{...base,assignee:null}],{
    ...defaults,search:'ux',assignee:'owner',priority:'high',sort:'Due date',
  })).toEqual([dated,base])
})

it('ignores invalid saved views and reads only the requested account key',()=>{
  localStorage.setItem('a',JSON.stringify([{name:'Today',filters:defaults,board:false}]))
  localStorage.setItem('b','[{}]')
  expect(readViews('a')).toHaveLength(1)
  expect(readViews('b')).toEqual([])
})

it('intersects sprint and epic filters and only includes unplanned tickets in the backlog',()=>{
  const sprint = crypto.randomUUID()
  const epic = crypto.randomUUID()
  const base:WorkItem = {id:crypto.randomUUID(),title:'Research',kind:'ticket',status:'todo',priority:'high',
    assignee:'owner',startDate:null,dueDate:null,description:'',labels:[],revision:1,points:null}
  const planned = {...base,id:crypto.randomUUID(),sprint,epic}
  const items:WorkItem[] = [planned,base,{...base,kind:'sprint',id:sprint}]
  expect(visibleItems(items,{...defaults,sprint,epic})).toEqual([planned])
  expect(visibleItems(items,{...defaults,sprint:'none'})).toEqual([base])
})

const issue:WorkItem={id:crypto.randomUUID(),title:'Login / Fix!',kind:'ticket',status:'todo',priority:'high',
  assignee:null,startDate:null,dueDate:null,description:'',labels:[],revision:1,points:3}

it('finds issues by reference and suggests safe branch names',()=>{
  expect(visibleItems([issue],{...defaults,search:reference(issue.id)})).toEqual([issue])
  expect(branchName(issue)).toMatch(/^tf-[a-f0-9]{8}-login-fix$/)
  expect(branchName({...issue,title:'../..'})).toBe(reference(issue.id).toLowerCase())
})

it('flags matching titles only within a work type',()=>{
  expect(similarItem([issue],'ticket','  LOGIN   / fix!')).toBe(issue)
  expect(similarItem([issue],'epic',issue.title)).toBeUndefined()
})

it('separates outstanding estimates and unknown work from completed points',()=>{
  expect(workload([issue,{...issue,status:'done'},{...issue,points:null,assignee:'owner'}]))
    .toEqual({points:3,unestimated:1,unassigned:1})
})

it('exports invoice amounts without receipt links or executable cells',()=>{
  const csv=invoiceCsv([{id:'inv_test',issued:1700000000,paid:null,amount:1200,amountPaid:0,status:'=formula',receipt:'private'}])
  expect(csv).toContain("'=formula")
  expect(csv).toContain('12.00,0.00')
  expect(csv).not.toContain('private')
})

it('shares only the project and validated view, preserving grouping and Unicode',()=>{
  const project=crypto.randomUUID()
  const view={version:1,filters:{...defaults,search:'₹ + & ?'},board:true,grouped:false} as const
  const link=new URL(viewLink('https://example.org/organizations/demo?issue=old&code=private#secret',project,view))
  expect([...link.searchParams.keys()]).toEqual(['project','layout'])
  expect(link.hash).toBe('')
  expect(link.searchParams.get('project')).toBe(project)
  expect(decodeView(link.searchParams.get('layout'))).toEqual(view)
})

it('rejects unknown fields, unsupported layouts and invalid query strings',()=>{
  const view={version:1,filters:defaults,board:true,grouped:false}
  for(const input of ['{','a'.repeat(1501),JSON.stringify({...view,role:'owner'}),JSON.stringify({...view,version:2})])
    expect(decodeView(input)).toBeNull()
})

it('filters labels exactly regardless of case and restores views saved before label filters',()=>{
  const item:WorkItem={id:crypto.randomUUID(),title:'Bug report',kind:'ticket',status:'todo',priority:'high',
    assignee:null,startDate:null,dueDate:null,description:'',labels:['BUG'],revision:1,points:null}
  expect(visibleItems([item,{...item,labels:['Debug']}],{...defaults,label:'Bug'})).toEqual([item])
  expect(decodeView(JSON.stringify({version:1,filters:{...defaults,label:undefined},board:false,grouped:true}))?.filters.label).toBe('')
})

it('nests visible children in sort order and keeps matches when the parent is filtered out',()=>{
  const rows=[{id:'c',parentId:'b'},{id:'b',parentId:'a'},{id:'d',parentId:'a'},{id:'a'}]
  expect(issueTree(rows).map(r=>[r.item.id,r.depth])).toEqual([['a',0],['b',1],['c',2],['d',1]])
  expect(issueTree(rows.slice(0,3)).map(r=>r.depth)).toEqual([0,1,0])
})

it('loads saved grouping and column choices and rejects invalid column identifiers',()=>{
  const view={name:'Planning',filters:defaults,board:false,hidden:['Points'],grouped:false}
  localStorage.setItem('planning',JSON.stringify([view]))
  expect(readViews('planning')).toEqual([view])
  localStorage.setItem('planning',JSON.stringify([{...view,hidden:['Unknown']}]))
  expect(readViews('planning')).toEqual([])
})

it('counts nested non-cancelled descendants and keeps old references searchable',()=>{
  const item:WorkItem={id:crypto.randomUUID(),issueNumber:42,title:'Parent',kind:'ticket',status:'todo',priority:'high',
    assignee:null,startDate:null,dueDate:null,description:'',labels:[],revision:1,points:null}
  const stats=hierarchy([item,{...item,id:'child',parentId:item.id},{...item,id:'grandchild',parentId:'child',status:'done'},
    {...item,id:'cancelled',parentId:item.id,status:'cancelled'}]).stats
  expect(stats.get(item.id)).toMatchObject({total:2,done:1})
  for(const search of ['TF-42',reference(item.id)])expect(visibleItems([item],{...defaults,search})).toEqual([item])
  expect(branchName(item)).toBe('tf-42-parent')
})

it('validates expanded workflows, including defaults and unique template names',()=>{
  expect(workflowSettings.safeParse(defaultSettings).success).toBe(true)
  const names={...defaultSettings.names,in_review:'QA',backlog:'Ideas',cancelled:'Rejected'}
  const template={name:'Bug',body:'Reproduction steps'}
  expect(workflowSettings.safeParse({...defaultSettings,names,templates:[template]}).success).toBe(true)
  expect(workflowSettings.safeParse({...defaultSettings,names:{...names,done:'qa'}}).success).toBe(false)
  expect(workflowSettings.safeParse({...defaultSettings,templates:[template,template]}).success).toBe(false)
})

const ticket:WorkItem={id:crypto.randomUUID(),title:'Research',kind:'ticket',status:'todo',priority:'high',
  assignee:null,startDate:null,dueDate:null,description:'',labels:[],revision:1,points:null}

it('groups only filtered issues in priority order with unassigned members last',()=>{
  const low={...ticket,id:crypto.randomUUID(),priority:'low' as const,assignee:'owner'}
  const rows=[low,ticket]
  const roster=new Map([['owner','Alex']])
  expect(boardGroups(rows,rows,roster,'Priority').map(g=>g.id)).toEqual(['high','low'])
  expect(boardGroups(rows,rows,roster,'Assignee').map(g=>g.name)).toEqual(['Alex','Unassigned'])
  expect(boardGroups([ticket],rows,roster,'Sprint')).toEqual([{name:'No sprint',id:'none',rows:[ticket]}])
  expect(boardGroups(rows,rows,roster,undefined)[0].rows).toEqual(rows)
})

it('restores swimlanes from shared layouts and rejects unknown groupings',()=>{
  const layout={version:1,filters:defaults,board:true,grouped:false,swimlane:'Epic'}
  expect(decodeView(JSON.stringify(layout))).toEqual(layout)
  expect(decodeView(JSON.stringify({...layout,swimlane:'Invalid'}))).toBeNull()
})

it('traces shortest dependencies and prevents indirect cycles even with repeated paths',()=>{
  const nodes=[{...ticket,id:'a',blockers:['b']},{...ticket,id:'b',blockers:['a']},
    {...ticket,id:'c',blockers:['current']},{...ticket,id:'d',blockers:['c']}]
  const trace=dependencyTrace(nodes,'current',['a','b','missing'])
  expect(trace.upstream.map(r=>r.depth)).toEqual([1,1,1])
  expect(trace.upstream[2].item).toBeUndefined()
  expect(trace.downstream.map(r=>r.depth)).toEqual([1,2])
  expect([...trace.cycleRisks]).toEqual(['c','d'])
})

it('uses the first matching literal priority rule and supports legacy settings',()=>{
  const first={contains:'API.',priority:'high' as const}
  const settings={...defaultSettings,rule:first}
  const next={...settings,additionalRules:[{contains:'bug',priority:'low' as const}]}
  expect(matchingPriority(settings,'API bug')).toBeUndefined()
  expect(matchingPriority(next,'api. bug')).toBe('high')
  expect(matchingPriority(next,'BUG')).toBe('low')
  expect(workflowSettings.safeParse({...next,rule:null}).success).toBe(false)
  expect(workflowSettings.safeParse({...next,additionalRules:[{...first,contains:' api. '}]}).success).toBe(false)
})

it('prevents cycles through children and the proposed parent before saving',()=>{
  const nodes=[{...ticket,id:'child',parentId:'current',blockers:['first']},
    {...ticket,id:'first'},{...ticket,id:'parent'},{...ticket,id:'later',blockers:['parent']}]
  const trace=dependencyTrace(nodes,'current',[],'parent')
  expect([...trace.invalidParents]).toEqual(['child','first'])
  expect([...trace.cycleRisks]).toEqual(['parent','later'])
  expect(dependencyTrace(nodes,'current',[],null).downstream).toEqual([])
})
