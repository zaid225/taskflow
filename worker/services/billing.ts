import type { BillingView, BillingInvoice } from '../../shared/schemas/billing'
import type { WorkerBindings } from '../db/client'
import type { billingRepository } from '../repositories/billing-repository'
import { RequestError } from '../lib/api-error'
import { hostedLink, razorpay, type Subscription } from './razorpay'

type Store = <T>(work:(repo:ReturnType<typeof billingRepository>)=>Promise<T>)=>Promise<T>
const busy=()=>new RequestError(409,'BILLING_PENDING','Checkout is being prepared. Refresh shortly. If this persists, contact the workspace administrator.')

function hasPaidAccess(sub:Subscription|undefined) {
  return !!sub && (sub.current_end??0)>Date.now()/1000 && sub.paid_count>0 &&
    ['active','completed','cancelled'].includes(sub.status)
}

async function attachCreatedSubscription(store:Store,id:string) {
  const attach=()=>store(repo=>repo.attach(id))
  try {return await attach()}
  catch(error){
    if(error instanceof RequestError)throw error
    // Retry only the database write for the same provider ID, including a lost commit acknowledgement.
    return attach()
  }
}

export async function manageBilling(env:WorkerBindings,org:string,store:Store,action:'read'|'subscribe'|'cancel'|'invoices'):Promise<BillingView | BillingInvoice[]> {
  // Each database operation runs in its own owner-checked transaction.
  const provider=razorpay(env)
  const mode=env.RAZORPAY_MODE
  if (!provider || (mode!=='test' && mode!=='live')) {
    await store(async()=>undefined)
    if(action!=='read') throw new RequestError(503,'DISABLED','Billing is unavailable.')
    return {mode:'disabled',status:'disabled'}
  }
  const row=await store(repo=>repo.read())
  if(row && !row.subscription) throw busy()
  let sub=row?.subscription ? await provider.fetch(row.subscription) : undefined
  if(action==='invoices') {
    if(!sub) return []
    const invoices=await provider.invoices(sub.id)
    const current=await store(repo=>repo.read())
    if(current?.subscription!==sub.id) throw busy()
    return invoices
  }
  const ended = sub && ['expired','completed','cancelled'].includes(sub.status)
  if(action==='subscribe' && (!sub || (ended && !hasPaidAccess(sub)))) {
    await provider.verifyPlan()
    // Commit the reservation before contacting the provider. Never resend an ambiguous POST.
    if(!await store(repo=>repo.reserve(row?.subscription??undefined))) throw busy()
    sub=await provider.create(org)
    if(!await attachCreatedSubscription(store,sub.id)) throw busy()
  }
  if(!sub) return {mode,status:'free'}
  let stopping=!!row?.cancellation && sub.id===row.subscription
  if(action==='cancel' && !stopping) {
    if(sub.status!=='active') throw new RequestError(409,'NOT_ACTIVE','Only active subscriptions can stop renewal here.')
    const id=sub.id
    sub=await provider.cancel(id)
    await store(repo=>repo.stopping(id))
    stopping=true
  }
  const report=hasPaidAccess(sub) ? await store(async repo=>{
    const current=await repo.read()
    if(current?.subscription!==sub.id)throw busy()
    return repo.report()
  }) : undefined
  return {mode,status:sub.status,checkout:hostedLink(sub),end:sub.current_end??undefined,stopping,report}
}
