import { createECDH } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { loadEnv } from 'vite'

// Check local inputs without making network calls or emitting configuration values.
const client = loadEnv('development', process.cwd(), 'VITE_')
const worker = existsSync('.dev.vars') ? parseEnv(readFileSync('.dev.vars', 'utf8')) : {}

function matchesKeyPair() {
  try {
    const key = createECDH('prime256v1')
    if (!/^[\w-]{43}$/.test(worker.VAPID_PRIVATE_KEY ?? '')) return false
    key.setPrivateKey(Buffer.from(worker.VAPID_PRIVATE_KEY, 'base64url'))
    return key.getPublicKey().toString('base64url') === worker.VAPID_PUBLIC_KEY
  } catch { return false }
}

function matchesProject() {
  try {
    const host = new URL(worker.DATABASE_URL).hostname
    return /^db\.[a-z0-9-]+\.supabase\.co$/.test(host) &&
      client.VITE_SUPABASE_URL?.replace(/\/$/, '') === 'https://' + host.slice(3)
  } catch { return false }
}

function report(name, checks) {
  const missing = Object.keys(checks).filter(key => !checks[key])
  console.log(name, missing.length ? '— check ' + missing.join(', ') : '— local inputs ready')
  if (missing.length) process.exitCode = 1
}

report('Inbox', {
  VITE_ISSUE_ALERTS_ENABLED: client.VITE_ISSUE_ALERTS_ENABLED === 'true',
  ISSUE_ALERTS_ENABLED: worker.ISSUE_ALERTS_ENABLED === 'true',
})
const subject = worker.VAPID_SUBJECT ?? ''
report('Browser push', {
  'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY': matchesKeyPair(),
  VAPID_SUBJECT: /^mailto:[^\s@?#]+@[^\s@?#]+$/.test(subject) ||
    (/^https:\/\/[^\s?#]+$/.test(subject) && URL.canParse(subject) && !new URL(subject).username && !new URL(subject).password),
})
report('Private Realtime', {
  'VITE_SUPABASE_URL against direct DATABASE_URL': matchesProject(),
  VITE_SUPABASE_PUBLISHABLE_KEY: /^sb_publishable_[\w-]+$/.test(client.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''),
  VITE_WORKSPACE_REALTIME_ENABLED: client.VITE_WORKSPACE_REALTIME_ENABLED === 'true',
})
console.log('Verify Clerk integration and delivery separately. Polling works without Realtime.')
