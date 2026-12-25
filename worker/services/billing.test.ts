import { afterEach,expect,it,vi } from 'vitest'
import { manageBilling } from './billing'
import type { billingRepository } from '../repositories/billing-repository'

afterEach(()=>vi.unstubAllGlobals())

it('recovers a lost subscription write acknowledgement without creating another checkout',async()=>{
  const org=crypto.randomUUID()
  const env={RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture',RAZORPAY_PLAN_ID:'plan_fixture'}
  const subscription={id:'sub_fixture',plan_id:'plan_fixture',quantity:1,total_count:5,status:'created',
    short_url:'https://rzp.io/rzp/test',paid_count:0,current_end:null}
  const fetch=vi.fn(async(url:string)=>url.endsWith('/plans/plan_fixture')
    ? Response.json({id:'plan_fixture',period:'yearly',interval:1,item:{currency:'INR',amount:1200}})
    : Response.json(subscription))
  vi.stubGlobal('fetch',fetch)
  let attached:string|undefined
  const attach=vi.fn(async(id:string)=>{
    if(!attached){
      attached=id
      throw new Error('Lost database acknowledgement after commit')
    }
    return id===attached
  })
  const repo:ReturnType<typeof billingRepository>={
    read:async()=>undefined,
    reserve:async()=>true,
    attach,
    stopping:vi.fn(),
    report:async()=>[],
  }
  expect(await manageBilling(env,org,async work=>work(repo),'subscribe')).toMatchObject({checkout:subscription.short_url})
  expect(attach.mock.calls).toEqual([[subscription.id],[subscription.id]])
  expect(fetch.mock.calls.map(([url])=>url)).toEqual([
    'https://api.razorpay.com/v1/plans/plan_fixture',
    'https://api.razorpay.com/v1/subscriptions',
  ])
})
