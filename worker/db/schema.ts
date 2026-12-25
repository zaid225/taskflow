import { sql } from 'drizzle-orm'
import { bigint, boolean, jsonb, check, date, foreignKey, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core'
import { taskPriorities, taskStatuses } from '../../shared/schemas/tasks'

export const githubIssueDeliveries = pgTable('github_issue_deliveries', {
  deliveryId: uuid('delivery_id').primaryKey(),
  digest: varchar('digest',{length:64}).notNull(),
  installationId: bigint('installation_id',{mode:'number'}).notNull(),
  repositoryId: bigint('repository_id',{mode:'number'}).notNull(),
  issueNumber: integer('issue_number').notNull(),
  action: text('action').notNull(),
  receivedAt: timestamp('received_at',{withTimezone:true}).notNull().defaultNow(),
  attempts: integer('attempts').notNull().default(0),
  lease:uuid('lease'),
  availableAt:timestamp('available_at',{withTimezone:true}).notNull().defaultNow(),
  outcome:text('outcome'),
  closedTicket:uuid('closed_ticket'),
  closedRevision:integer('closed_revision'),
  bindingId:uuid('binding_id'),
}, table=>[
  uniqueIndex('github_issue_deliveries_digest').on(table.digest),
  index('github_issue_deliveries_received').on(table.receivedAt,table.deliveryId),
  check('github_issue_deliveries_action',sql`${table.action} in ('closed', 'reopened')`),
  check('github_issue_deliveries_ids',sql`${table.installationId} > 0 and ${table.repositoryId} > 0 and ${table.issueNumber} > 0`),
  index('github_issue_deliveries_pending').on(table.availableAt,table.deliveryId).where(sql`${table.outcome} is null`),
  index('github_issue_deliveries_closed').on(table.bindingId,table.closedTicket,table.closedRevision)
    .where(sql`${table.closedTicket} is not null`),
]).enableRLS()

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
  description: varchar('description', { length: 500 }).default('').notNull(),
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
  description: varchar('description', { length: 500 }).default('').notNull(),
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
  triageAccepted:boolean('triage_accepted').notNull().default(false),
  snoozedUntil:timestamp('snoozed_until',{withTimezone:true,mode:'string'}),
  lane:uuid('lane_id'),
  duplicateOf:uuid('duplicate_of'),
  stage:varchar('stage',{length:16}).$type<'backlog'|'in_review'|'cancelled'>(),
  parentId:uuid('parent_id'),
  blockers:uuid('blockers').array().notNull().default(sql`'{}'`),
  kind: varchar('kind',{length:10}).$type<'ticket' | 'sprint' | 'epic'>().notNull(),
  title: varchar('title',{length:160}).notNull(),
  description: varchar('description',{length:2000}).default('').notNull(),
  priority: taskPriority('priority').default('medium').notNull(),
  assignee: varchar('assignee',{length:36}),
  startDate: date('start_date'),
  dueDate: date('due_date'),
  points: integer('points'),
  labels: varchar('labels',{length:32}).array().default(sql`'{}'`).notNull(),
  revision: integer('revision').default(1).notNull(),
  status: taskStatus('status').default('todo').notNull(),
}, t => [
  uniqueIndex('work_project_issue').on(t.projectId,t.id),
  foreignKey({name:'work_duplicate_target',columns:[t.projectId,t.duplicateOf],foreignColumns:[t.projectId,t.id]}),
  check('work_triage',sql`(not ${t.triageAccepted} and ${t.snoozedUntil} is null) or (${t.kind}='ticket' and (not ${t.triageAccepted} or ${t.snoozedUntil} is null))`),
  check('work_duplicate',sql`${t.duplicateOf} is null or (${t.kind}='ticket' and ${t.duplicateOf}<>${t.id} and ${t.stage} is not distinct from 'cancelled')`),
  check('work_stage',sql`${t.stage} in ('backlog','in_review','cancelled')`),
  check('work_blockers',sql`cardinality(${t.blockers}) <= 24`),
  index('work_parent_idx').on(t.projectId,t.parentId),
  check('work_dates',sql`${t.startDate} <= ${t.dueDate}`),
  check('work_points',sql`${t.points} BETWEEN 0 AND 100`),
  check('work_labels',sql`cardinality(${t.labels}) <= 8`),
  index('org_work_project_idx').on(t.projectId), check('org_work_kind',sql`${t.kind} in ('ticket','sprint','epic')`),check('org_work_title',sql`length(trim(${t.title})) >= 3`)]).enableRLS()

export const projectRepos = pgTable('project_repositories', {
  projectId: uuid('project_id').primaryKey().references(() => orgProjects.id, { onDelete: 'cascade' }),
  repository: varchar('repository', { length: 140 }).notNull(),
}).enableRLS()

export const githubProjectBindings = pgTable('github_project_bindings',{
  projectId:uuid('project_id').primaryKey().references(()=>orgProjects.id,{onDelete:'cascade'}),
  id:uuid('id').notNull().defaultRandom(),
  ownerId:varchar('owner_id',{length:255}).notNull(),
  installationId:bigint('installation_id',{mode:'number'}).notNull(),
  repositoryId:bigint('repository_id',{mode:'number'}).notNull(),
  repository:varchar('repository',{length:140}).notNull(),
  enabledAt:timestamp('enabled_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[
  uniqueIndex('github_project_bindings_repository').on(t.installationId,t.repositoryId),
  check('github_project_bindings_ids',sql`${t.installationId}>0 and ${t.repositoryId}>0`),
]).enableRLS()

export const ticketPlans = pgTable('project_ticket_plans', {
  ticket: uuid('ticket').primaryKey().references(() => projectWork.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id').notNull().references(() => orgProjects.id, { onDelete: 'cascade' }),
  sprint: uuid('sprint').references(() => projectWork.id, { onDelete: 'set null' }),
  epic: uuid('epic').references(() => projectWork.id, { onDelete: 'set null' }),
  source: varchar('source', { length: 180 }),
}, t => [uniqueIndex('project_source_unique').on(t.projectId, t.source)]).enableRLS()

export const issueComments = pgTable('project_issue_comments', {
  id: uuid('id').primaryKey(),
  itemId: uuid('item_id').notNull().references(() => projectWork.id, {onDelete:'cascade'}),
  author: varchar('author',{length:255}).notNull(),
  body: varchar('body',{length:1500}).notNull(),
  parent: uuid('parent'),
  createdAt: timestamp('created_at',{withTimezone:true}).defaultNow().notNull(),
}, t => [
  index('issue_thread_order').on(t.itemId,t.createdAt),
  uniqueIndex('issue_comment_key').on(t.itemId,t.id),
  foreignKey({columns:[t.itemId,t.parent],foreignColumns:[t.itemId,t.id],name:'issue_reply_parent'}).onDelete('cascade'),
  check('issue_comment_body',sql`length(trim(${t.body})) > 0 AND ${t.id} <> ${t.parent}`),
]).enableRLS()

export const issueCommentReactions = pgTable('issue_comment_reactions', {
  commentId: uuid('comment_id').notNull().references(()=>issueComments.id,{onDelete:'cascade'}),
  actor: varchar('actor',{length:255}).notNull(),
  reaction: varchar('reaction',{length:12}).notNull(),
}, t=>[
  primaryKey({columns:[t.commentId,t.actor,t.reaction]}),
  check('issue_comment_reaction_type',sql`${t.reaction} IN ('like', 'celebrate', 'eyes')`),
]).enableRLS()

export const organizationBilling = pgTable('organization_billing', {
  orgId: uuid('org_id').notNull().references(()=>organizations.id),
  mode: varchar('mode',{length:4}).notNull(),
  subscription: varchar('subscription',{length:64}),
  cancellation: timestamp('cancellation',{withTimezone:true}),
}, t=>[
  uniqueIndex('billing_scope').on(t.orgId,t.mode),
  uniqueIndex('billing_subscription').on(t.subscription),
  check('billing_mode',sql`${t.mode} in ('test','live')`),
]).enableRLS()

export const workspaceDocuments = pgTable('workspace_documents',{
  id:uuid('id').primaryKey(),
  org:uuid('org_id').notNull().references(()=>organizations.id,{onDelete:'cascade'}),
  title:varchar('title',{length:120}).notNull(),
  body:varchar('body',{length:8000}).notNull(),
  revision:integer('revision').notNull().default(1),
  updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[index('documents_recent').on(t.org,t.updatedAt),
  check('valid_document',sql`length(trim(${t.title})) >= 2 and ${t.revision} > 0`)]).enableRLS()

export const inboxReceipts = pgTable('inbox_receipts',{
  actor:varchar('actor',{length:255}).notNull(),
  comment:uuid('comment_id').notNull().references(()=>issueComments.id,{onDelete:'cascade'}),
},t=>[uniqueIndex('inbox_reader').on(t.comment,t.actor)]).enableRLS()

export const workspaceRules = pgTable('workspace_rules',{
  org:uuid('org_id').primaryKey().references(()=>organizations.id,{onDelete:'cascade'}),
  config:jsonb('config').notNull(),
}).enableRLS()

export const issueSubscriptions=pgTable('issue_subscriptions',{
  actor:varchar('actor',{length:255}).notNull(),
  item:uuid('item').notNull().references(()=>projectWork.id,{onDelete:'cascade'}),
},t=>[uniqueIndex('issue_subscription_actor_item').on(t.actor,t.item)]).enableRLS()

export const issueAlerts = pgTable('issue_alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  item: uuid('item').notNull().references(() => projectWork.id, {onDelete:'cascade'}),
  recipient: varchar('recipient',{length:255}).notNull(),
  kind: varchar('kind',{length:16}).notNull(),
  detail: varchar('detail',{length:160}).notNull(),
  source: text('source').notNull(),
  created: timestamp('created',{withTimezone:true}).defaultNow().notNull(),
  seen: timestamp('seen',{withTimezone:true}),
}, t => [
  check('alert_kind',sql`${t.kind} in ('assignment','status','priority','due','mention','reply','comment')`),
  uniqueIndex('alert_source').on(t.item,t.recipient,t.kind,t.source),
  index('alert_history').on(t.recipient,t.created,t.id),
]).enableRLS()

export const alertPrefs = pgTable('alert_preferences',{
  org: uuid('org').notNull().references(()=>organizations.id,{onDelete:'cascade'}),
  actor: varchar('actor',{length:255}).notNull(),
  muted: text('muted').array().notNull().default(sql`'{}'`),
},t=>[uniqueIndex('alert_preferences_key').on(t.org,t.actor)]).enableRLS()

export const pushDevices = pgTable('push_devices',{
  id: uuid('id').defaultRandom().primaryKey(),
  org: uuid('org').notNull().references(()=>organizations.id,{onDelete:'cascade'}),
  actor: varchar('actor',{length:255}).notNull(),
  endpoint: varchar('endpoint',{length:1800}).notNull(),
  cursor: timestamp('cursor_at',{withTimezone:true}).defaultNow().notNull(),
  retry: timestamp('retry_at',{withTimezone:true}).defaultNow().notNull(),
  attempts: integer('attempts').default(0).notNull(),
},t=>[uniqueIndex('push_device_key').on(t.org,t.endpoint),index('push_actor').on(t.actor,t.org)]).enableRLS()

export const workspaceTeams = pgTable('workspace_teams', {
  id: uuid('id').defaultRandom().primaryKey(),
  orgId: uuid('org_id').notNull().references(()=>organizations.id,{onDelete:'cascade'}),
  name: varchar('name',{length:64}).notNull(),
  members: uuid('members').array().notNull(),
  revision: integer('revision').notNull().default(1),
}, t=>[uniqueIndex('team_name_unique').on(t.orgId,sql`lower(${t.name})`)]).enableRLS()

export const issueCounters = pgTable('issue_counters', {
  orgId: uuid('org_id').primaryKey().references(()=>organizations.id,{onDelete:'cascade'}),
  lastNumber: integer('last_number').notNull(),
}).enableRLS()

export const issueReferences = pgTable('issue_references', {
  item: uuid('item').primaryKey().references(()=>projectWork.id,{onDelete:'cascade'}),
  orgId: uuid('org_id').notNull().references(()=>organizations.id,{onDelete:'cascade'}),
  number: integer('number').notNull(),
  creator: varchar('creator',{length:255}),
},t=>[uniqueIndex('org_issue_number').on(t.orgId,t.number)]).enableRLS()

export const cycleScopeEvents = pgTable('cycle_scope_events',{
  id:uuid('id').defaultRandom().primaryKey(),
  projectId:uuid('project_id').notNull().references(()=>orgProjects.id,{onDelete:'cascade'}),
  ticket:uuid('ticket').notNull(),
  title:varchar('title',{length:160}).notNull(),
  fromCycle:uuid('from_cycle'),
  toCycle:uuid('to_cycle'),
  rollover:boolean('rollover').notNull(),
  at:timestamp('at',{withTimezone:true,mode:'string'}).defaultNow().notNull(),
},t=>[
  index('cycle_scope_events_project_time').on(t.projectId,t.at,t.id),
  check('cycle_scope_must_change',sql`${t.fromCycle} is distinct from ${t.toCycle}`),
]).enableRLS()

export const cycleCommitments = pgTable('cycle_commitments',{
  cycleId:uuid('cycle_id').primaryKey().references(()=>projectWork.id,{onDelete:'cascade'}),
  projectId:uuid('project_id').notNull().references(()=>orgProjects.id,{onDelete:'cascade'}),
  tickets:jsonb('tickets').$type<string[]>().notNull(),
  points:integer('points').notNull(),
},t=>[index('cycle_commitments_project').on(t.projectId)]).enableRLS()

export const cycleClosures = pgTable('cycle_closures',{
  id:uuid('id').defaultRandom().primaryKey(),
  projectId:uuid('project_id').notNull().references(()=>orgProjects.id,{onDelete:'cascade'}),
  source:uuid('source').notNull(),
  target:uuid('target').notNull(),
  closedAt:timestamp('closed_at',{withTimezone:true,mode:'string'}).defaultNow().notNull(),
  summary:jsonb('summary').$type<Omit<import('../../shared/schemas/project-work').CycleClosure,'id'|'source'|'target'|'closedAt'>>().notNull(),
},t=>[index('cycle_closures_project_time').on(t.projectId,t.closedAt,t.id)]).enableRLS()

export const projectViews = pgTable('project_views',{
  revision:integer('revision').default(1).notNull(),
  id:uuid('id').defaultRandom().primaryKey(),
  projectId:uuid('project_id').notNull().references(()=>orgProjects.id,{onDelete:'cascade'}),
  name:varchar('name',{length:40}).notNull(),
  layout:jsonb('layout').$type<import('../../shared/schemas/project-view').SharedView>().notNull(),
},t=>[uniqueIndex('project_view_name').on(t.projectId,sql`lower(${t.name})`)]).enableRLS()

export const projectRecords=pgTable('project_records',{
  id:uuid('id').primaryKey(),
  projectId:uuid('project_id').notNull().references(()=>orgProjects.id,{onDelete:'cascade'}),
  revision:integer('revision').notNull(),
  content:jsonb('content').$type<Omit<import('../../shared/schemas/project-record').ProjectRecord,'id'|'revision'>>().notNull(),
  updatedAt:timestamp('updated_at',{withTimezone:true}).defaultNow().notNull(),
},t=>[index('project_records_order').on(t.projectId,t.updatedAt)]).enableRLS()

export const documentHistory=pgTable('workspace_document_history',{
  document:uuid('document').notNull().references(()=>workspaceDocuments.id,{onDelete:'cascade'}),
  revision:integer('revision').notNull(),
  title:varchar('title',{length:120}).notNull(),
  body:text('body').notNull(),
  savedAt:timestamp('saved_at',{withTimezone:true}).notNull(),
},t=>[uniqueIndex('doc_revision_unique').on(t.document,t.revision)]).enableRLS()

export const issueEvents=pgTable('issue_events',{
  id:uuid('id').primaryKey().defaultRandom(),
  item:uuid('item').notNull().references(()=>projectWork.id,{onDelete:'cascade'}),
  at:timestamp('at',{withTimezone:true}).default(sql`clock_timestamp()`).notNull(),
  revision:integer('revision').notNull(),
  actor:varchar('actor',{length:255}),
  before:varchar('before',{length:16}),
  after:varchar('after',{length:16}).notNull(),
  points:integer('points'),
  changed:text('changed').array().notNull(),
},t=>[index('issue_event_lookup').on(t.item,t.at)]).enableRLS()

export const teamSpaces = pgTable('team_spaces',{
  id:uuid().primaryKey().references(()=>workspaceTeams.id).references(()=>orgProjects.id),
  orgId:uuid('org_id').notNull().references(()=>organizations.id,{onDelete:'cascade'}),
  prefix:varchar({length:6}).notNull(),
  guests:uuid().array().notNull(),
  private:integer().notNull(),
  config:jsonb(),
  counter:integer().notNull().default(0),
},t=>[uniqueIndex('team_prefix_unique').on(t.orgId,t.prefix),
  check('team_prefix_format',sql`${t.prefix} ~ '^[A-Z]{2,6}$' and ${t.prefix} <> 'TF' and ${t.private} in (0,1)`)]).enableRLS()

export const teamNumbers=pgTable('team_numbers',{
  item:uuid().primaryKey().references(()=>projectWork.id,{onDelete:'cascade'}),
  team:uuid().notNull().references(()=>teamSpaces.id,{onDelete:'cascade'}),
  number:integer().notNull(),
},t=>[uniqueIndex('team_sequence').on(t.team,t.number)]).enableRLS()

// Delegations end automatically when editor access is removed.
export const teamManagers = pgTable('team_managers', {
  team: uuid().notNull().references(()=>teamSpaces.id,{onDelete:'cascade'}),
  member: uuid().notNull(),
},t=>[
  uniqueIndex('team_manager_unique').on(t.team,t.member),
  foreignKey({columns:[t.team,t.member],foreignColumns:[projectEditors.projectId,projectEditors.memberId]}).onDelete('cascade'),
]).enableRLS()

// The issue retains its owning team, number, discussion and hierarchy when assigned to a project.
export const issueProjects = pgTable('issue_projects',{
  issue: uuid().primaryKey().references(()=>teamNumbers.item,{onDelete:'cascade'}),
  project: uuid().notNull().references(()=>orgProjects.id,{onDelete:'cascade'}),
},t=>[index('linked_project_idx').on(t.project)]).enableRLS()

export const projectSchedules=pgTable('project_schedules',{
  id:uuid('id').primaryKey(),
  project:uuid('project_id').notNull().references(()=>orgProjects.id,{onDelete:'cascade'}),
  actor:varchar('actor',{length:255}).notNull(),
  kind:varchar('kind',{length:8}).$type<'ticket'|'sprint'>().notNull(),
  title:varchar('title',{length:140}).notNull(),
  interval:integer('interval_days').$type<1|7|14|28>().notNull(),
  next:date('next_date').notNull(),
  previous:uuid('previous'),
  history:jsonb('history').$type<import('../../shared/schemas/schedules').Schedule['history']>().notNull().default([]),
},t=>[
  index('schedule_due').on(t.next,t.id),
  uniqueIndex('single_cycle_schedule').on(t.project).where(sql`${t.kind}='sprint'`),
  check('schedule_interval',sql`${t.kind} in ('sprint','ticket') and (${t.interval} in (7,14,28) or (${t.interval}=1 and ${t.kind}='ticket'))`),
]).enableRLS()
