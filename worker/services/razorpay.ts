import { z } from 'zod'
import { annualCycles, annualPaise, type BillingInvoice } from '../../shared/schemas/billing'
import type { WorkerBindings } from '../db/client'
import { RequestError } from '../lib/api-error'

const subscriptionId = z.string().regex(/^sub_[a-zA-Z0-9]{1,60}$/)
const unavailable = () => new RequestError(502,'BILLING_UNAVAILABLE','Could not verify billing with Razorpay. Refresh before trying again.')
const subscription = z.object({
  id:subscriptionId, plan_id:z.string(), status:z.enum(['created','authenticated','active','pending','halted','paused','expired','cancelled','completed']),
  current_end:z.int().nullable(), paid_count:z.int().nonnegative(), quantity:z.literal(1),
  total_count:z.literal(annualCycles), short_url:z.string().nullish(),
})
export type Subscription = z.infer<typeof subscription>

export function razorpay(env:WorkerBindings) {
  const {RAZORPAY_MODE:mode,RAZORPAY_KEY_ID:key,RAZORPAY_KEY_SECRET:secret,RAZORPAY_PLAN_ID:plan}=env
  if ((mode!=='test' && mode!=='live') || !key?.startsWith('rzp_'+mode+'_') || !secret ||
      !plan || !/^plan_[a-zA-Z0-9]+$/.test(plan) || (mode==='live' && env.APP_ENV!=='production')) return null
  async function call<T>(route:string,schema:z.ZodType<T>,body?:object):Promise<T> {
    try {
      const res=await fetch('https://api.razorpay.com/v1/'+route,{
        method:body?'POST':'GET', redirect:'error', signal:AbortSignal.timeout(8000),
        headers:{Authorization:'Basic '+btoa(key+':'+secret),'Content-Type':'application/json'},
        body:body?JSON.stringify(body):undefined,
      })
      if(!res.ok) throw unavailable()
      return schema.parse(await res.json())
    } catch {throw unavailable()}
  }
  const matched = subscription.refine(s=>s.plan_id===plan)
  return {
    async invoices(id:string):Promise<BillingInvoice[]> {
      const invoice = z.object({
        id:z.string().regex(/^inv_[a-zA-Z0-9]+$/), subscription_id:z.literal(id),
        currency:z.literal('INR'), amount:z.int().nonnegative(), amount_paid:z.int().nonnegative(),
        created_at:z.int().positive(), paid_at:z.int().positive().nullable(),
        status:z.enum(['draft','issued','paid','partially_paid','cancelled','expired','deleted']),
        short_url:z.string().nullish(),
      })
      const result = await call('invoices?subscription_id='+subscriptionId.parse(id),
        z.object({items:z.array(invoice).max(100)}))
      return result.items.map(row=>({
        id:row.id, issued:row.created_at, paid:row.paid_at, amount:row.amount,
        amountPaid:row.amount_paid, status:row.status,
        receipt:row.status==='paid' ? safeLink(row.short_url) : undefined,
      })).sort((a,b)=>b.issued-a.issued)
    },
    verifyPlan:()=>call('plans/'+plan,z.object({
      id:z.literal(plan), period:z.literal('yearly'), interval:z.literal(1),
      item:z.object({amount:z.literal(annualPaise),currency:z.literal('INR')}),
    })),
    create:(org:string)=>call('subscriptions',matched,{
      plan_id:plan,quantity:1,total_count:annualCycles,customer_notify:true,
      expire_by:Math.floor(Date.now()/1000)+86400,notes:{taskflow_org:org},
    }),
    fetch:(id:string)=>call('subscriptions/'+subscriptionId.parse(id),matched.refine(s=>s.id===id)),
    cancel:(id:string)=>call('subscriptions/'+subscriptionId.parse(id)+'/cancel',matched.refine(s=>s.id===id),{cancel_at_cycle_end:true}),
  }
}

export function hostedLink(sub:Subscription) {
  if(sub.status==='created') return safeLink(sub.short_url)
}

function safeLink(value:unknown) {
  const url = z.url().safeParse(value)
  if(!url.success) return
  const link = new URL(url.data)
  if(link.origin==='https://rzp.io' && !link.username && !link.password) return link.href
}
