import { readFileSync } from 'node:fs'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { expect, it } from 'vitest'

it('declares an additive owner-bound cascade and restricted RLS migration', () => {
  const sql = readFileSync('drizzle/0002_subtasks.sql', 'utf8')
  const migrations = readMigrationFiles({ migrationsFolder: 'drizzle' })
  expect(migrations[2].sql.join('\n')).toContain('subtasks_parent_owner_fk')
  expect(migrations[1].folderMillis).toBeLessThan(migrations[2].folderMillis)
  expect(sql.indexOf('CREATE UNIQUE INDEX')).toBeLessThan(sql.indexOf('FOREIGN KEY'))
  expect(sql).toMatch(/FOREIGN KEY \("task_id","user_id"\) REFERENCES "public"\."tasks" \("id","user_id"\) ON DELETE CASCADE/)
  expect(sql).toMatch(/ALTER TABLE "public"\."subtasks" ENABLE ROW LEVEL SECURITY/)
  expect(sql).toMatch(/REVOKE ALL ON TABLE public\.subtasks FROM PUBLIC, anon, authenticated, service_role/)
  expect(sql).toMatch(/ALTER POLICY subtasks_clerk_owner ON public\.subtasks TO taskflow_runtime/)
  expect(sql).toMatch(/INSERT \(task_id, user_id, title\), UPDATE \(title, completed_at\)/)
  expect(sql.match(/user_id = NULLIF\(current_setting\('taskflow\.clerk_user_id', true\), ''\)/g)).toHaveLength(2)
  expect(sql).not.toMatch(/(?:DROP|TRUNCATE) TABLE|ALTER TABLE "public"\."tasks"/i)
})
