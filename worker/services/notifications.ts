import type { notificationRepository } from '../repositories/notifications'
import { RequestError } from '../lib/api-error'
import type { AlertKind } from '../../shared/schemas/notifications'

export function notificationService(repo:ReturnType<typeof notificationRepository>,publicKey:string|null) {
  return {
    history:repo.history,
    async read(ids:string[]) {
      const unique=[...new Set(ids)]
      if((await repo.read(unique)).length!==unique.length) throw new RequestError(404,'NOT_FOUND','Notification unavailable.')
    },
    async testDestination(endpoint:string) {
      const device=(await repo.devices()).find(row=>row.endpoint===endpoint)
      if(!device) throw new RequestError(404,'NOT_FOUND','Enable push on this browser first.')
      if(!publicKey) throw new RequestError(503,'PUSH_DISABLED','Browser push is not configured.')
      return device.endpoint
    },
    async disableAll() {
      await repo.lock()
      await repo.removeAll()
    },
    async settings(){ return {deviceCount:await repo.deviceCount(),muted:(await repo.settings())[0]?.muted??[],publicKey} },
    save:(muted:AlertKind[])=>repo.save([...new Set(muted)]),
    async device(endpoint:string,action:'check'|'enable'|'disable'){
      if(action==='disable'){await repo.remove(endpoint);return false}
      if(action==='enable') await repo.lock()
      const devices=await repo.devices()
      if(devices.some(d=>d.endpoint===endpoint)) return true
      if(action==='check') return false
      if(!publicKey) throw new RequestError(503,'PUSH_DISABLED','Browser push is not configured.')
      if(devices.length>=10) throw new RequestError(409,'DEVICE_LIMIT','Remove another device before adding this one.')
      if(!(await repo.register(endpoint)).rows.length) throw new RequestError(409,'UNAVAILABLE','This subscription is unavailable.')
      return true
    },
  }
}
