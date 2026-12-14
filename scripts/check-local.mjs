import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { loadEnv } from 'vite'

const worker = existsSync('.dev.vars') ? parseEnv(readFileSync('.dev.vars','utf8')) : {}
const client = loadEnv('development', process.cwd())
function check(label, ok, optional = false) {
  console.log(ok ? 'OK' : optional ? 'Optional setup missing or invalid' : 'Check', label)
  if (!ok && !optional) process.exitCode = 1
}
check('root .dev.vars', existsSync('.dev.vars'))
check('APP_ENV development', worker.APP_ENV === 'development')
check('Clerk publishable keys match', worker.CLERK_PUBLISHABLE_KEY &&
  worker.CLERK_PUBLISHABLE_KEY === client.VITE_CLERK_PUBLISHABLE_KEY)
check('CLERK_SECRET_KEY present', worker.CLERK_SECRET_KEY)
check('CLERK_AUTHORIZED_PARTIES includes localhost on port 8787',
  worker.CLERK_AUTHORIZED_PARTIES?.split(',').some(p => p.trim()==='http://localhost:8787'))
check('Organization routes enabled for npm run dev',
  (process.env.VITE_ORGANIZATIONS_ENABLED || 'true') === 'true' &&
  (worker.ORGANIZATIONS_ENABLED ?? 'true') === 'true')
const db = URL.canParse(worker.DATABASE_URL) ? new URL(worker.DATABASE_URL) : null
check('Restricted DATABASE_URL with verified TLS', db?.username.split('.')[0]==='taskflow_runtime' &&
  db.searchParams.get('sslmode')==='verify-full')
check('Local database CA', existsSync(process.env.NODE_EXTRA_CA_CERTS || './prod-ca-2021.crt'))
check('No private billing variables exposed by Vite', !Object.keys(client).some(k=>k.startsWith('VITE_RAZORPAY_')))
check('RAZORPAY_MODE for sandbox', worker.RAZORPAY_MODE==='test', true)
check('RAZORPAY_KEY_ID for sandbox', worker.RAZORPAY_KEY_ID?.startsWith('rzp_test_'), true)
check('RAZORPAY_KEY_SECRET present', worker.RAZORPAY_KEY_SECRET?.trim(), true)
check('RAZORPAY_PLAN_ID format', /^plan_[a-zA-Z0-9]+$/.test(worker.RAZORPAY_PLAN_ID), true)
console.log('Local configuration only. No external connections or payment attempts.')
