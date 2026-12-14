import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { RequestError } from '../lib/api-error'

export interface WorkerBindings {
  CLERK_PUBLISHABLE_KEY?: string
  CLERK_SECRET_KEY?: string
  CLERK_AUTHORIZED_PARTIES?: string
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
  ISSUE_WORKFLOW_ENABLED?:string
  GITHUB_REVIEW_TOKEN?:string
  GITHUB_REVIEW_PROJECT?:string
  GITHUB_REVIEW_REPOSITORY?:string
  ORGANIZATIONS_ENABLED?: string
  APP_ENV?: string
  AI_PLANNING_ENABLED?: string
  OPENAI_API_KEY?: string
  OPENAI_PLANNING_MODEL?: string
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
