import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { RequestError } from '../lib/api-error'

export interface WorkerBindings {
  CLERK_PUBLISHABLE_KEY?: string
  CLERK_SECRET_KEY?: string
  CLERK_AUTHORIZED_PARTIES?: string
  WORKSPACE_EVENTS_ENABLED?:string
  RAZORPAY_WEBHOOK_SECRET?:string
  MCP_GRANT_SECRET?:string
  AI_REQUESTS_PER_MINUTE?:string
  AI_MAX_OUTPUT_TOKENS?:string
  RAZORPAY_MODE?: string
  RAZORPAY_KEY_ID?: string
  RAZORPAY_KEY_SECRET?: string
  RAZORPAY_PLAN_ID?: string
  SUPABASE_BUCKET_REGION?: string
  SUPABASE_STORAGE_ACCESS_KEY_ID?: string
  SUPABASE_URL?: string
  SUPABASE_STORAGE_SECRET_KEY?: string
  HYPERDRIVE?: Hyperdrive
  DATABASE_URL?: string
  COLLABORATION_ENABLED?: string
  ISSUE_IMAGES_ENABLED?:string
  ISSUE_REACTIONS_ENABLED?:string
  SHARED_VIEW_EDITING_ENABLED?:string
  ISSUE_ALERTS_ENABLED?:string
  VAPID_PRIVATE_KEY?:string
  VAPID_PUBLIC_KEY?:string
  VAPID_SUBJECT?:string
  ISSUE_INTAKE_ENABLED?:string
  PROJECT_SCHEDULES_ENABLED?:string
  CYCLE_HISTORY_ENABLED?:string
  CYCLE_COMMITMENTS_ENABLED?:string
  CYCLE_SCOPE_TIMELINE_ENABLED?:string
  TEAM_SPACES_ENABLED?:string
  WORKSPACE_TEAMS_ENABLED?:string
  ISSUE_WORKFLOW_ENABLED?:string
  GITHUB_APP_ID?: string
  GITHUB_APP_SLUG?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  GITHUB_PRIVATE_KEY?: string
  GITHUB_TOKEN_ENCRYPTION_KEY?: string
  GITHUB_WEBHOOK_SECRET?: string
  GITHUB_WEBHOOK_INTAKE_ENABLED?: string
  GITHUB_AUTOMATIC_SYNC_ENABLED?: string
  GITHUB_REVIEW_TOKEN?:string
  GITHUB_REVIEW_PROJECT?:string
  GITHUB_REVIEW_REPOSITORY?:string
  ORGANIZATIONS_ENABLED?: string
  APP_ENV?: string
  LOCAL_TEAM_PREVIEW?:string
  LOCAL_GEMINI_MODEL?:string
  AI_PLANNING_ENABLED?: string
  OPENROUTER_API_KEY?: string
  OPENROUTER_PLANNING_MODEL?: string
}

export type TaskDatabase = NodePgDatabase<Record<string, never>>

export type DatabaseConnection = { db: TaskDatabase; close: () => Promise<void> }

export function openDatabase(env: WorkerBindings): DatabaseConnection {
  const connectionString = env.HYPERDRIVE?.connectionString ??
    (env.APP_ENV === 'development' ? env.DATABASE_URL : undefined)
  if (!connectionString) {
    throw new RequestError(503, 'DATABASE_UNAVAILABLE', 'The task database is unavailable.')
  }

  let poolUrl = connectionString
  if (!env.HYPERDRIVE) {
    const url = new URL(connectionString)
    if (url.searchParams.get('sslmode') !== 'verify-full') {
      throw new RequestError(503, 'DATABASE_UNAVAILABLE', 'The task database is unavailable.')
    }

    // Local Workerd trusts the CA loaded by the dev command, outside its filesystem.
    url.searchParams.delete('sslrootcert')
    poolUrl = url.href
  }

  // Worker sockets belong to one request. Hyperdrive pools connections upstream.
  const pool = new Pool({ connectionString: poolUrl, max: 1, connectionTimeoutMillis: 5_000 })
  return { db: drizzle(pool), close: () => pool.end() }
}
