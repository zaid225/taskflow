import { Hono,type Context } from 'hono'
import { orgIdSchema } from '../../shared/schemas/organizations'
import { disableAllInput, deviceInput, historyQuery, preferences } from '../../shared/schemas/notifications'
import { markRead } from '../../shared/schemas/workspace-tools'
import { withClerkTransaction } from '../db/authenticated-transaction'
import type { openDatabase } from '../db/client'
import type { ApiEnv } from '../middleware/clerk-session'
import { parse,readJson } from '../lib/request'
import { RequestError } from '../lib/api-error'
import { organizationRepository } from '../repositories/organization-repository'
import { organizationService } from '../services/organization-service'
import { notificationRepository } from '../repositories/notifications'
import { notificationService } from '../services/notifications'
import { pushKey, sendTestPush } from '../services/web-push'

export function notificationRoutes(connect:typeof openDatabase) {
  const routes=new Hono<ApiEnv>()
  async function run<T>(c:Context<ApiEnv>, work:(service:ReturnType<typeof notificationService>)=>Promise<T>){
    if(c.env.ISSUE_ALERTS_ENABLED!=='true') throw new RequestError(404,'NOT_FOUND','Notifications unavailable.')
    const org=parse(orgIdSchema,c.req.param('org'))
    const actor=c.get('userId')
    const {db,close}=connect(c.env)
    try {
      return await withClerkTransaction(db,actor,async tx=>{
        await organizationService(organizationRepository(tx,actor),actor).authorize(org,false)
        return work(notificationService(notificationRepository(tx,org,actor),pushKey(c.env)))
      })
    } finally {await close()}
  }
  routes.get('/',async c=>{
    const {before}=parse(historyQuery,c.req.query())
    return c.json({data:await run(c,s=>s.history(before))})
  })
  routes.post('/read',async c=>{
    const {ids}=parse(markRead,await readJson(c))
    await run(c,s=>s.read(ids))
    return c.body(null,204)
  })
  routes.get('/settings',async c=>c.json({data:await run(c,s=>s.settings())}))
  routes.put('/settings',async c=>{
    const {muted}=parse(preferences,await readJson(c))
    await run(c,s=>s.save(muted))
    return c.body(null,204)
  })
  routes.post('/push/test',async c=>{
    const {endpoint}=parse(deviceInput,await readJson(c))
    const destination=await run(c,s=>s.testDestination(endpoint))
    // Release the database connection before waiting on the push gateway.
    return c.json({data:await sendTestPush(c.env,c.get('userId'),destination)})
  })
  routes.post('/push/disable-all',async c=>{
    parse(disableAllInput,await readJson(c))
    await run(c,s=>s.disableAll())
    return c.body(null,204)
  })
  for(const action of ['check','enable','disable'] as const) routes.post('/push/'+action,async c=>{
    const {endpoint}=parse(deviceInput,await readJson(c))
    return c.json({data:await run(c,s=>s.device(endpoint,action))})
  })
  return routes
}
