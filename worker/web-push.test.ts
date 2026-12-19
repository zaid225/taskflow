import { afterEach, expect, it, vi } from 'vitest'
import { deliver, dispatchAlerts, pushKey } from './services/web-push'
import { pushEndpoint } from '../shared/schemas/notifications'

const endpoint='https://fcm.googleapis.com/fcm/send/'+'x'.repeat(40)
afterEach(()=>vi.unstubAllGlobals())

it('never calls push services with missing credentials or arbitrary endpoints',async()=>{
  const connect=vi.fn()
  await dispatchAlerts({ORGANIZATIONS_ENABLED:'true'},connect)
  expect(connect).not.toHaveBeenCalled()
  expect(pushKey({})).toBeNull()
  for(const url of ['http://localhost','https://fcm.googleapis.com.evil.com/fcm/send/xxxxxxxxxxxx',
    endpoint+'?redirect=bad',endpoint+'/../other','https://example.com/']) {
    expect(pushEndpoint.safeParse(url).success).toBe(false)
  }
})

it('accepts HTTPS push contacts without exposing credentials or query parameters', () => {
  const keys = { VAPID_PUBLIC_KEY: 'B' + 'a'.repeat(86), VAPID_PRIVATE_KEY: 'b'.repeat(43) }
  const contact = (VAPID_SUBJECT: string) => pushKey({ ...keys, VAPID_SUBJECT })
  expect(contact('https://example.org/support')).toBe(keys.VAPID_PUBLIC_KEY)
  for (const value of ['', 'http://example.org', 'https://user@example.org', 'https://example.org/?private', 'https://[']) {
    expect(contact(value)).toBeNull()
  }
})

it('signs a generic push for the provider origin and handles expiry and temporary failure',async()=>{
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const key=await crypto.subtle.exportKey('jwk',keys.privateKey)
  const env={
    VAPID_PRIVATE_KEY:key.d,
    VAPID_PUBLIC_KEY:Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url'),
    VAPID_SUBJECT:'mailto:contact@example.org',
  }
  let status=201
  const send=vi.fn(async (_url:string,init:RequestInit)=>{
    expect(init.redirect).toBe('error')
    expect(init.body).toBeUndefined()
    const token=new Headers(init.headers).get('Authorization')!.split('t=')[1].split(',')[0]
    const [header,payload,sig]=token.split('.')
    expect(JSON.parse(Buffer.from(payload,'base64url').toString()).aud).toBe(new URL(endpoint).origin)
    expect(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,Buffer.from(sig,'base64url'),
      new TextEncoder().encode(header+'.'+payload))).toBe(true)
    return new Response(null,{status})
  })
  vi.stubGlobal('fetch',send)
  expect(await deliver(env,endpoint)).toBe('sent')
  status=410
  expect(await deliver(env,endpoint)).toBe('expired')
  status=503
  expect(await deliver(env,endpoint)).toBe('retry')
  expect(send).toHaveBeenCalledTimes(3)
})
