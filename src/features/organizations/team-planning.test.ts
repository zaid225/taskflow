import { expect, it } from 'vitest'
import { completionBlocked } from '../../../shared/schemas/issue-workflow'
import type { WorkItem } from '../../../shared/schemas/project-work'
import { needsTriage, triageQueue, planningPeriod } from './issue-tools'

const ticket:WorkItem={id:crypto.randomUUID(),title:'Review output',kind:'ticket',status:'todo',assignee:null,
  description:'',startDate:null,dueDate:null,priority:'medium',points:null,labels:[],revision:1}

it('keeps closed, assigned and non-ticket items out of team triage',()=>{
  expect(needsTriage(ticket)).toBe(true)
  expect(needsTriage({...ticket,status:'done'})).toBe(false)
  expect(needsTriage({...ticket,status:'cancelled'})).toBe(false)
  expect(needsTriage({...ticket,kind:'epic'})).toBe(false)
  expect(needsTriage({...ticket,assignee:'owner'})).toBe(false)
})

it('uses inclusive cycle dates and gives terminal states precedence',()=>{
  const today='2026-12-15'
  expect(planningPeriod(ticket,today)).toBe('Unscheduled')
  expect(planningPeriod({...ticket,startDate:today,dueDate:today},today)).toBe('Current')
  expect(planningPeriod({...ticket,startDate:'2026-12-16'},today)).toBe('Upcoming')
  expect(planningPeriod({...ticket,dueDate:'2026-12-14'},today)).toBe('Overdue')
  expect(planningPeriod({...ticket,status:'done',dueDate:'2026-12-14'},today)).toBe('Closed')
})

it('requires done prerequisites and accounts for nested work under cancelled children',()=>{
  const ids=new Set([ticket.id])
  const child:WorkItem={...ticket,id:crypto.randomUUID(),parentId:ticket.id,status:'cancelled'}
  const nested={...ticket,id:crypto.randomUUID(),parentId:child.id}
  expect(completionBlocked([ticket,child],ids)).toBe(false)
  expect(completionBlocked([ticket,child,nested],ids)).toBe(true)
  const blocked={...ticket,blockers:[child.id]}
  expect(completionBlocked([blocked,child],ids)).toBe(true)
  expect(completionBlocked([blocked,{...child,status:'done'}],ids)).toBe(false)
})

it('returns snoozed tickets to incoming at the exact expiry, across time zones',()=>{
  const snoozedUntil='2026-12-18T05:30:00+05:30'
  const expiry=Date.parse('2026-12-18T00:00:00Z')
  expect(triageQueue({snoozedUntil},expiry-1)).toBe('Snoozed')
  expect(triageQueue({snoozedUntil},expiry)).toBe('Incoming')
  expect(triageQueue({triageAccepted:true})).toBe('Accepted')
  expect(triageQueue({})).toBe('Incoming')
})
