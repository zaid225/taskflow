import { Buffer } from 'node:buffer'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { WorkerBindings } from '../db/client'
import { RequestError, unauthenticated } from '../lib/api-error'
import { razorpay, type Subscription } from './razorpay'

const event = z.object({
  event:z.string().startsWith('subscription.'),
  payload:z.object({subscription:z.object({entity:z.object({
    id:z.string().regex(/^sub_[a-zA-Z0-9]{1,60}$/), plan_id:z.string(),
  })})}),
})

export async function reconcile(env:WorkerBindings,body:Uint8Array,signature:string,
  record:(mode:string,digest:string,sub:Subscription)=>Promise<void>) {
  const secret=env.RAZORPAY_WEBHOOK_SECRET
  const provider=razorpay(env)
  if(env.WORKSPACE_EVENTS_ENABLED!=='true'||!secret||!provider||!env.RAZORPAY_MODE)
    throw new RequestError(503,'DISABLED','Billing reconciliation unavailable.')
  const mac=createHmac('sha256',secret).update(body).digest()
  if(!/^[a-f0-9]{64}$/i.test(signature)||!timingSafeEqual(mac,Buffer.from(signature,'hex')))throw unauthenticated()
  let raw:unknown
  try { raw=JSON.parse(new TextDecoder().decode(body)) }
  catch {throw new RequestError(400,'INVALID_EVENT','Malformed event.')}
  const parsed=event.safeParse(raw)
  if(!parsed.success)return
  const entity=parsed.data.payload.subscription.entity
  if(entity.plan_id!==env.RAZORPAY_PLAN_ID)return
  const current=await provider.fetch(entity.id)
  await record(env.RAZORPAY_MODE,createHash('sha256').update(body).digest('hex'),current)
}
