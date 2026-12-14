// @vitest-environment jsdom
import { expect, it } from 'vitest'
import type { WorkItem } from '../../../shared/schemas/project-work'
import { branchName, reference, similarItem, workload } from './issue-tools'
import { invoiceCsv } from './invoice-export'
import { issueTree, defaults, visibleItems, readViews, decodeView, viewLink } from './issue-views'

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
