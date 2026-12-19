import { z } from 'zod'

export const kinds = ['assignment','status','priority','due','mention','reply','comment'] as const
export type AlertKind = typeof kinds[number]
export const preferences = z.strictObject({muted:z.array(z.enum(kinds)).max(kinds.length)})
export const historyQuery = z.strictObject({before:z.uuid().optional()})
// Only browser push destinations. No redirects, custom ports, or userinfo.
export const pushEndpoint = z.string().max(1800).regex(
  /^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm|wp)\/send|updates\.push\.services\.mozilla\.com\/wpush\/v[12]|web\.push\.apple\.com)\/[A-Za-z0-9_:=.-]{12,}$/
).refine(value=>!value.includes('..'))
export const deviceInput = z.strictObject({endpoint:pushEndpoint})
export const disableAllInput = z.strictObject({confirm:z.literal(true)})
export type AlertSettings = {deviceCount:number; muted:AlertKind[]; publicKey:string|null}
