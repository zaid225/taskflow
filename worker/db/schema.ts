import { sql } from 'drizzle-orm'
import { check, date, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core'
import { taskPriorities, taskStatuses } from '../../shared/schemas/tasks'

export const taskStatus = pgEnum('task_status', taskStatuses)
export const taskPriority = pgEnum('task_priority', taskPriorities)

export const tasks = pgTable('tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: varchar('user_id', { length: 255 }).notNull(),
  title: varchar('title', { length: 160 }).notNull(),
  description: text('description'),
  status: taskStatus('status').default('todo').notNull(),
  priority: taskPriority('priority').default('medium').notNull(),
  dueDate: date('due_date', { mode: 'string' }),
  position: integer('position').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, (table) => [
  uniqueIndex('tasks_id_user_id_unique').on(table.id, table.userId),
  index('tasks_owner_status_position_idx').on(table.userId, table.status, table.position, table.id),
  index('tasks_owner_updated_idx').on(table.userId, table.updatedAt),
  check('tasks_title_nonblank', sql`length(btrim(${table.title})) > 0`),
  check('tasks_owner_nonblank', sql`length(btrim(${table.userId})) > 0`),
  check('tasks_position_nonnegative', sql`${table.position} >= 0`),
  check('tasks_completed_consistency', sql`(${table.status} = 'done') = (${table.completedAt} IS NOT NULL)`),
]).enableRLS()

export const userProfiles = pgTable('user_profiles', {
  userId: varchar('user_id', { length: 255 }).primaryKey(),
  displayName: varchar('display_name', { length: 80 }),
}, (table) => [
  check('user_profiles_owner_nonblank', sql`length(btrim(${table.userId})) > 0`),
  check('user_profiles_display_name_nonblank', sql`length(btrim(${table.displayName})) > 0`),
]).enableRLS()


export const subtasks = pgTable('subtasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  taskId: uuid('task_id').notNull(),
  userId: varchar('user_id', { length: 255 }).notNull(),
  title: varchar('title', { length: 160 }).notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  foreignKey({
    name: 'subtasks_parent_owner_fk',
    columns: [table.taskId, table.userId],
    foreignColumns: [tasks.id, tasks.userId],
  }).onDelete('cascade'),
  index('subtasks_parent_owner_created_idx').on(table.taskId, table.userId, table.createdAt, table.id),
  check('subtasks_title_length', sql`length(regexp_replace(${table.title}, '^[[:space:]]+|[[:space:]]+$', '', 'g')) >= 3`),
]).enableRLS()

export const projects = pgTable('ticket_projects', {
  sourceId: uuid('source_id').primaryKey(),
  ownerId: varchar('owner_id', { length: 255 }).notNull(),
  name: varchar('name', { length: 160 }).notNull(),
}, t => [
  foreignKey({ columns: [t.sourceId, t.ownerId], foreignColumns: [tasks.id, tasks.userId] }).onDelete('cascade'),
  uniqueIndex('ticket_projects_source_owner_idx').on(t.sourceId, t.ownerId),
  check('ticket_projects_name_length', sql`length(trim(${t.name})) >= 3`),
]).enableRLS()

export const projectMembers = pgTable('ticket_project_members', {
  projectId: uuid('project_id').notNull(),
  ownerId: varchar('owner_id', { length: 255 }).notNull(),
  memberId: varchar('member_id', { length: 255 }).notNull(),
}, t => [
  foreignKey({ columns: [t.projectId, t.ownerId], foreignColumns: [projects.sourceId, projects.ownerId] }).onDelete('cascade'),
  uniqueIndex('ticket_members_project_user_idx').on(t.projectId, t.memberId),
]).enableRLS()

export const projectTickets = pgTable('project_tickets', {
  ticketId: uuid('ticket_id').primaryKey(),
  projectId: uuid('project_id').notNull(),
  ownerId: varchar('owner_id', { length: 255 }).notNull(),
}, t => [
  foreignKey({ columns: [t.projectId, t.ownerId], foreignColumns: [projects.sourceId, projects.ownerId] }).onDelete('cascade'),
  foreignKey({ columns: [t.ticketId, t.ownerId], foreignColumns: [tasks.id, tasks.userId] }).onDelete('cascade'),
  index('project_tickets_project_idx').on(t.projectId),
]).enableRLS()

export const ticketComments = pgTable('ticket_comments', {
  id: uuid('id').defaultRandom().primaryKey(),
  ticketId: uuid('ticket_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  authorId: varchar('author_id', { length: 255 }).notNull(),
  parentId: uuid('parent_id'),
  body: varchar('body', { length: 4000 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  linkedTaskId: uuid('linked_task_id').references(() => tasks.id, { onDelete: 'set null' }),
}, t => [
  uniqueIndex('ticket_comments_id_ticket_idx').on(t.id, t.ticketId),
  foreignKey({ columns: [t.parentId, t.ticketId], foreignColumns: [t.id, t.ticketId] }).onDelete('cascade'),
  index('ticket_comments_ticket_time_idx').on(t.ticketId, t.createdAt, t.id),
  check('ticket_comment_body_length', sql`length(trim(${t.body})) > 0`),
  check('ticket_comment_root_resolution', sql`${t.parentId} is null or (${t.resolvedAt} is null and ${t.id} <> ${t.parentId})`),
]).enableRLS()

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  ownerId: varchar('owner_id', { length: 255 }).notNull(),
}, t => [check('organization_name_length', sql`length(trim(${t.name})) >= 2`)]).enableRLS()

export const orgMembers = pgTable('organization_members', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  userId: varchar('user_id', { length: 255 }).notNull(),
  joinedVia: varchar('joined_via', { length: 320 }).notNull(),
}, t => [uniqueIndex('org_members_unique').on(t.orgId, t.userId)]).enableRLS()

export const orgInvites = pgTable('organization_invitations', {
  digest: varchar('digest', { length: 64 }).primaryKey(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  email: varchar('email', { length: 320 }).notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedBy: uuid('accepted_by').references(() => orgMembers.id, { onDelete: 'cascade' }),
}, t => [index('org_invites_org_email').on(t.orgId,t.email)]).enableRLS()

export const orgProjects = pgTable('organization_projects', {
  id: uuid('id').primaryKey(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 100 }).notNull(),
  status: taskStatus('status').default('todo').notNull(),
}, t => [index('org_projects_org_idx').on(t.orgId), check('org_project_name', sql`length(trim(${t.name})) >= 2`)]).enableRLS()

export const projectEditors = pgTable('organization_project_editors', {
  projectId: uuid('project_id').notNull().references(() => orgProjects.id, { onDelete: 'cascade' }),
  memberId: uuid('member_id').notNull().references(() => orgMembers.id, { onDelete: 'cascade' }),
}, t => [uniqueIndex('project_editor_unique').on(t.projectId,t.memberId)]).enableRLS()

export const projectWork = pgTable('organization_work_items', {
  id: uuid('id').primaryKey(),
  projectId: uuid('project_id').notNull().references(() => orgProjects.id, { onDelete: 'cascade' }),
  kind: varchar('kind',{length:10}).$type<'ticket' | 'sprint' | 'epic'>().notNull(),
  title: varchar('title',{length:160}).notNull(),
  status: taskStatus('status').default('todo').notNull(),
}, t => [index('org_work_project_idx').on(t.projectId), check('org_work_kind',sql`${t.kind} in ('ticket','sprint','epic')`),check('org_work_title',sql`length(trim(${t.title})) >= 3`)]).enableRLS()
