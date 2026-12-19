import { createCipheriv,createDecipheriv,randomBytes } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { z } from 'zod'
import { RequestError,unauthenticated } from '../lib/api-error'
import type { WorkerBindings } from '../db/client'

const claims=z.strictObject({user:z.string().min(1),session:z.string().regex(/^sess_[a-zA-Z0-9]+$/),until:z.int()})
function key(env:WorkerBindings) {
  if(!env.MCP_GRANT_SECRET||!/^[a-f0-9]{64}$/i.test(env.MCP_GRANT_SECRET))
    throw new RequestError(503,'MCP_DISABLED','Project grants are unavailable.')
  return Buffer.from(env.MCP_GRANT_SECRET,'hex')
}
export function issueGrant(env:WorkerBindings,url:string,user:string,session:string){
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key(env),iv)
  cipher.setAAD(Buffer.from(url))
  const info=claims.parse({user,session,until:Date.now()+900000})
  const bytes=Buffer.concat([iv,cipher.update(JSON.stringify(info)),cipher.final(),cipher.getAuthTag()])
  return 'tfm_'+bytes.toString('base64url')
}

export async function verifyGrant(env:WorkerBindings,url:string,token:string){
  const secret=key(env)
  if(!env.CLERK_SECRET_KEY||!/^tfm_[A-Za-z0-9_-]{50,1024}$/.test(token))throw unauthenticated()
  try {
    const data=Buffer.from(token.slice(4),'base64url')
    const cipher=createDecipheriv('aes-256-gcm',secret,data.subarray(0,12))
    cipher.setAAD(Buffer.from(url))
    cipher.setAuthTag(data.subarray(-16))
    const info=claims.parse(JSON.parse(Buffer.concat([cipher.update(data.subarray(12,-16)),cipher.final()]).toString()))
    if(info.until<=Date.now())throw unauthenticated()
    const response=await fetch('https://api.clerk.com/v1/sessions/'+info.session,{
      headers:{Authorization:'Bearer '+env.CLERK_SECRET_KEY},redirect:'error',signal:AbortSignal.timeout(5000),
    })
    if(!response.ok)throw unauthenticated()
    z.object({id:z.literal(info.session),user_id:z.literal(info.user),status:z.literal('active')}).parse(await response.json())
    return info.user
  }catch{throw unauthenticated()}
}
