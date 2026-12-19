import { Buffer } from 'node:buffer'
import { RequestError } from '../lib/api-error'
import { sql } from 'drizzle-orm'
import { openDatabase, type WorkerBindings } from '../db/client'
import { pushEndpoint } from '../../shared/schemas/notifications'

function validContact(subject = '') {
  if (/^mailto:[^\s@?#]+@[^\s@?#]+$/.test(subject)) return true
  if (!/^https:\/\/[^\s?#]+$/.test(subject)) return false
  try {
    const url = new URL(subject)
    return !url.username && !url.password
  } catch {
    return false
  }
}

export function pushKey(env:WorkerBindings) {
  return /^B[\w-]{86}$/.test(env.VAPID_PUBLIC_KEY??'') && /^[\w-]{43}$/.test(env.VAPID_PRIVATE_KEY??'')
    && validContact(env.VAPID_SUBJECT) ? env.VAPID_PUBLIC_KEY! : null
}

const encode = (value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url')

export async function deliver(env:WorkerBindings,endpoint:string) {
  const key=pushKey(env)
  if(!key || !pushEndpoint.safeParse(endpoint).success) return 'expired'
  const bytes=Buffer.from(key,'base64url')
  const privateKey=await crypto.subtle.importKey('jwk',{
    kty:'EC',crv:'P-256',d:env.VAPID_PRIVATE_KEY,
    x:bytes.subarray(1,33).toString('base64url'),y:bytes.subarray(33).toString('base64url'),
  },{name:'ECDSA',namedCurve:'P-256'},false,['sign'])
  const claims={aud:new URL(endpoint).origin,sub:env.VAPID_SUBJECT,exp:Math.floor(Date.now()/1000)+3600}
  const input=encode({typ:'JWT',alg:'ES256'})+'.'+encode(claims)
  const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,new TextEncoder().encode(input))
  const jwt=input+'.'+Buffer.from(signature).toString('base64url')
  // Empty push wakes the service worker without disclosing issue data.
  const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
    headers:{Authorization:'vapid t='+jwt+', k='+key,TTL:'600'}})
  await response.body?.cancel()
  return response.ok?'sent':[404,410].includes(response.status)?'expired':'retry'
}

// Best-effort per isolate. Never store browser endpoints in the cooldown map.
const testCooldown = new Map<string,number>()

export async function sendTestPush(env:WorkerBindings, actor:string, destination:string) {
  const now=Date.now()
  for(const [id,until] of testCooldown) if(until<=now) testCooldown.delete(id)
  if(testCooldown.has(actor) || testCooldown.size>=1000) {
    throw new RequestError(429,'PUSH_LIMIT','Wait one minute before sending another test.')
  }
  testCooldown.set(actor,now+60000)
  const result=await deliver(env,destination).catch(()=>'retry')
  if(result==='expired') throw new RequestError(409,'PUSH_EXPIRED','This subscription expired. Disable push and enable it again.')
  if(result!=='sent') throw new RequestError(502,'PUSH_UNAVAILABLE','The push provider did not confirm acceptance. Try again later.')
  return {accepted:true}
}

export async function dispatchAlerts(env:WorkerBindings, connect=openDatabase) {
  if(env.ISSUE_ALERTS_ENABLED!=='true'||env.ORGANIZATIONS_ENABLED!=='true') return
  const {db,close}=connect(env)
  try {
    await db.execute(sql`select taskflow_org.due_alerts()`)
    if(!pushKey(env)) return
    const {rows}=await db.execute<{device:string;destination:string;watermark:string}>(
      sql`select device,destination,watermark::text from taskflow_org.claim_push()`)
    for(let i=0;i<rows.length;i+=4) {
      await Promise.all(rows.slice(i,i+4).map(async job=>{
        const result=await deliver(env,job.destination).catch(()=>'retry')
        await db.execute(sql`select taskflow_org.finish_push(${job.device},${job.watermark},${result})`)
      }))
    }
  } catch {
    throw new Error('Notification dispatch failed.')
  } finally {await close()}
}
