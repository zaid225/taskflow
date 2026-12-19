import { dispatchSchedules } from './services/schedules'
import { createApp } from './app'
import { dispatchAlerts } from './services/web-push'
import type { WorkerBindings } from './db/client'

const app = createApp()
export default {
  fetch: app.fetch,
  scheduled: (_event: ScheduledController, env: WorkerBindings) => Promise.all([dispatchAlerts(env),dispatchSchedules(env)]).then(()=>undefined),
}
