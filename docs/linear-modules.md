# TaskFlow module review

See the [26-module readiness review](readiness-review.md) for rollout order, acceptance tests and cost controls.

The comparison covers selected public product documentation. It does not cover every Linear screen or an authenticated Linear tenant. TaskFlow retains its personal task space and separate shared projects.

| Module and reference | TaskFlow implementation | Further work |
| --- | --- | --- |
| [My issues](https://linear.app/docs/my-issues) | Assigned, Created (numbered issues), Subscribed and comment Activity views with direct subscription controls | Broader activity history, automatic subscriptions and focus ranking |
| [Inbox](https://linear.app/docs/inbox) | Latest 50 comments by others across accessible work, private read receipts with local fallback, mark all read, snoozing, mentions and optional following | Migration 0013 adds persistent issue alerts, individual preferences and optional Web Push. Hosted activation pending |
| [Triage](https://linear.app/docs/triage) | Open unassigned issues with optional shared acceptance and 24-hour snooze under 0022 | Verify two-editor conflicts and add automatic routing |
| [Projects](https://linear.app/docs/projects) | Project switching, editors, progress, next open deadline, high priority count, owner report and linked health, milestone, release and request entries | Scheduled project updates |
| [Issues](https://linear.app/docs/creating-issues) | Properties, labels, comments, revisions, links, assignment, Markdown preview, display columns and optional nested tickets, prerequisites and extra stages | Recurring issues and workflow transitions beyond six base stages |
| [Templates](https://linear.app/docs/issue-templates) | Empty issue descriptions accept four editable presets and up to eight workspace templates | Required fields |
| [Custom views](https://linear.app/docs/custom-views) | Local List and Board filters, sort choices and named views plus owner-published project layouts | Cross-device personal preferences |
| [Initiatives](https://linear.app/docs/initiatives) and [updates](https://linear.app/docs/project-updates) | Project initiatives with leads, dates and linked issue progress, plus a three-month roadmap | Cross-project initiative hierarchy, recurring updates and drag scheduling |
| [Teams](https://linear.app/docs/teams) | Owner-managed rosters and optional private team spaces with read-only previews | External guests and teams independent of the project container |
| [GitHub](https://linear.app/docs/github) | Public snapshots, authorized private issue import and review polling | Durable installation mapping, branch association and verified two-way synchronization |

## Local implementation and release gates

The table includes local code. The database extensions below require separate migration approval and staging verification. Keep WORKSPACE_TEAMS_ENABLED false until migrations 0014 through 0017 have all been applied in order after 0013. No new provider credentials are needed for these modules.

| Migration | Behavior and boundaries |
| --- | --- |
| 0014_workspace_teams | People shows owner-only rosters of up to 100 current membership IDs. A confirmed grant copies the current roster to individual project editor grants in one transaction. Later roster edits do not revoke access. Remove editors in project settings. Removed membership IDs are ignored and filtered on the next save. |
| 0014_workspace_teams | Tickets receive immutable TF numbers per workspace. The insert trigger serializes allocation per organization. Backfill orders existing UUIDs deterministically and leaves authors unknown. The backfill locks work item writes, so schedule a maintenance window. UUID links and old reference searches continue to work. |
| 0015_project_views | Owners can publish up to 12 layouts per project from Filters. All project editors see shared search terms and filters. Removing a layout does not remove issues. |
| 0016_project_records | More → Project updates stores project-visible releases, changelogs, milestones, health and internal customer requests. Each entry supports up to 30 existing same-project tickets. Documents retain up to 20 previous versions. Restoring opens a draft and saving checks the current revision. |
| 0017_issue_events | Project updates → Activity shows the last 50 ticket changes. Seven-day throughput counts first observed completions of existing tickets. Cycle time requires an observed move into progress before completion. There is no historical backfill or immutable compliance audit. |

The flag controls application access. Installing the SQL starts triggers even while the flag is off. Check trigger ownership and grants with the restricted role in staging. Verify private project visibility, concurrent ticket creation, roster changes, revoked access, shared view delivery and stale document edits with two signed-in accounts. Test rollback on an isolated database. Do not roll back to a Worker that rejects expanded workflow settings once owners have saved them.

Workspace search matches titles of documents and projects plus visible issue identifiers, titles, projects and labels. It also searches document text, work descriptions and comments across accessible projects. Nested progress counts completed descendants and excludes cancelled ones. Open prerequisites are advisory unless the manager requires resolution before completion. Workflow settings customize names and colors for six fixed stages. Project updates do not publish public release pages or send customer messages.

## Board, dependencies and automation

- In a project board, choose Swimlanes to divide filtered work by priority, assignee, type, sprint or epic. Each group has its own status columns. Drag within a group to change status. Use the editor to reassign or replan work. Local views, copied links and published layouts retain this setting. Older layouts open without swimlanes.
- In the advanced issue editor, expand Dependency map to inspect prerequisites and dependents by shortest distance. Parent and blocker edits update the map before save. The Worker still validates the combined graph. A link describes structure, regardless of completion state.
- Under Settings → Automation, order up to eight literal title phrases. The first case-insensitive match sets priority on ticket creation and GitHub import. Test a title without submitting a ticket. Removing all rules disables matching. Existing tickets keep their priorities.
- Update the Worker and client together. Legacy single-rule settings remain readable. Older strict schemas may reject records saved with additionalRules or swimlane. Retain a compatible rollback build or remove those extensions before downgrading.

## Suggested delivery order

1. Prove multi-account isolation and [annual checkout](annual-billing.md) on staging. Verify project switching and editor revocation on mobile and desktop.
2. Validate workspace numbering, six customizable stage labels and colors, then verify recurring issues. Preserve old status meanings during any migration.
3. Add durable notification events and a proper intake queue. Keep read state private to the recipient.
4. Verify shared templates and views before adding initiative updates.
5. Add GitHub App installation and signed webhooks with replay protection and explicit project mapping.

Each database or deployment step needs separate approval.

## Workspace navigation and screenshots

The supplied screenshots informed the inset workspace, compact navigation, issue grouping, properties panel and split inbox. Open My work for searchable All projects, All issues, Labels, Triage and Roadmap. Project completion divides finished tickets by all visible tickets, excluding cancelled tickets, epics and sprints. Labels count matching tickets across accessible projects. Selecting a label includes completed issues. Edit labels on individual issues. Labels can have configured colors and descriptions. Group by status can be turned off for global sorting.

People filters current member IDs and roles. The organization directory does not expose personal profile or email data. The inbox syncs read markers for the latest 50 comments. Local markers can be synced manually after failures. Public GitHub pull requests open on GitHub for review. AI Planning Studio offers editable brief examples with the existing provider and consent controls. See [Workspace tools](workspace-tools.md) for shared notes, label groups, lane names and ticket priority automation. Scheduled jobs and two-way review sync remain outside this implementation.

## Incremental delivery

| Area | Available locally | Remaining |
| --- | --- | --- |
| Issues | Search by full ID or TF shorthand. Full UUID links remain authoritative because prefixes may collide. | Synced personal views |
| Collaboration | Snooze a comment until 9 AM tomorrow on this browser. Only the latest 50 comments are loaded. | Durable reminders, general file attachments and simultaneous editing |
| Planning | Remaining points, unestimated and unassigned counts per sprint or epic, confirmed sprint rollover and local capacity limits | Shared capacity and cross-project initiative rollups |
| Developer tools | Copy a suggested branch name and use read-only project MCP over HTTP | Verified two-way sync, hosted MCP deployment and client OAuth discovery |
| Automation | Duplicate warning for matching normalized titles of the same type in the current project | General trigger rules and agent-driven triage |
| Billing | Export loaded invoice amounts and timestamps without receipt links | Webhook reconciliation, refunds and subscription administration |

## Workspace layout

The expanded sidebar provides direct destinations for issues, triage, projects, roadmap, labels and documents. Settings include role-dependent rules and billing. The organization switcher shares the settings logo. Inline tabs remain available on mobile, when collapsed and while organization discovery is unavailable.

## Sharing and sprint capacity

Copy view link includes the project UUID, filters, sorting, grouping and List or Board mode. Treat the link as potentially sensitive. Search terms are included after confirmation and may appear in browser history or HTTP logs. The recipient must already have project access. The URL captures filter choices, not the underlying records. Opening a link does not overwrite saved views. Invalid layouts fall back to the default list.

In Backlog → Sprints, expand Sprint capacity to set a personal point limit for each sprint. This preference is scoped by account, organization, project and sprint in the current browser. Allocation includes completed tickets and excludes missing estimates, which are counted separately. Limits are advisory.

## Cross-project views

My issues uses verified membership for Assigned and the current actor’s explicit follows for Subscribed. Activity orders tickets by the latest comment by that actor. Neither other subscribers nor their comment timestamps are returned by these fields. Project work items lack a reliable creator field, so a Created view requires future attribution support. Do not infer creators from assignees or owners.

All issues defaults to open tickets. Active excludes backlog, done and cancelled. Backlog selects the backlog stage. Use the closed-work checkbox on All to include finished and cancelled tickets. Search includes labels, project names, titles and identifiers. Choose status groups, highest priority first or earliest due date first. New issue opens the existing project composer. Select the intended project before entering a draft.

All projects sorts by name, nearest open issue deadline, open high-priority count or open issue count. Next due includes overdue work. It is derived from issue dates and does not set a project target date.

## Project issue editing

In List or Board, focus a title and use J or K to move, X to toggle a ticket and Enter to open it. Select all includes every matching ticket, including collapsed groups. It excludes sprints and epics. Filtering clears selection. Each Apply action changes one property on up to 50 tickets. If a selected ticket changes, review the current records and reselect before retrying.

PATCH /api/v1/organizations/:org/projects/:project/items accepts unique item IDs with expected revisions and one change to status, priority or assignee. The service checks access and assignment eligibility. One project-scoped SQL update runs inside the existing Clerk transaction. A count mismatch throws before commit. A stale or inaccessible row therefore rolls back the whole selection.

Named views now save grouping and hidden properties. Existing saved views still open. A copied link carries a snapshot of these settings and filters. Editing that snapshot does not update another user’s link.

## Release comparison and acceptance checks

The following checks distinguish capabilities demonstrated by local tests from the remaining work for a shared service. The product references describe the comparison target.

| Workflow | TaskFlow today | Next acceptance check |
| --- | --- | --- |
| [My issues](https://linear.app/docs/my-issues) | Explicit follows, assigned tickets and latest personal comments | Verify historical attribution stays unknown and test created-by-me lists and automatic subscriptions across two accounts. |
| [Triage](https://linear.app/docs/triage) | Open unassigned issues with optional shared acceptance and 24-hour snooze under 0022 | Verify two-editor conflicts and add automatic routing |
| [Custom views](https://linear.app/docs/custom-views) | Local settings, snapshot links and published project layouts | Add revision checks for concurrent updates. Test concurrent changes and immediate access revocation. |
| [Cycles](https://linear.app/docs/use-cycles) | Manual sprints and optional UTC automatic cycles | Support timezone-aware scheduling, retry a missed rollover without double-moving work, and retain completion history. |
| [Recurring issues](https://linear.app/docs/creating-issues) | Owner schedules with retry protection | Verify hosted cron and add workspace time zones. |
| [Notifications](https://linear.app/docs/notifications) | Issue alerts, read state and local snooze | Test delivery and individual preferences with two devices. Verify revoked members see no new or cached content. |
| [GitHub](https://linear.app/docs/github) | Project-bound read-only review polling | Verify installation identity, signed events, replay protection and repository removal before permitting write-back. |
| [Billing](https://razorpay.com/docs/payments/subscriptions/subscribe-to-webhooks/) | Owner report, annual INR 12 per organization, up to five payments, provider checks on demand | Exercise test checkout, renewal, failed charge, refund and cancellation. Reconcile duplicate and delayed events before granting access. |

A hundred paid organizations at the configured price yield ₹1,200 gross per year before costs. Measure storage, transfer, database usage, mail, payment costs and support per organization. Keep paid AI and uncapped uploads outside the plan until usage budgets are tested.

See [Workspace inbox delivery](workspace-realtime.md) for optional Supabase private broadcasts, polling fallback and device-local alert preferences.

## Team spaces and issue navigation

Migration 0018 adds team_spaces and team_numbers with RLS, a per-team sequence trigger and two restricted read functions. Keep TEAM_SPACES_ENABLED off until 0014–0020 have been reviewed and applied in order. Enabling also requires organizations, WORKSPACE_TEAMS_ENABLED and ISSUE_WORKFLOW_ENABLED. Test against an isolated staging database before release.

In People, an owner can save a roster without a prefix or give it a permanent prefix to provision a dedicated project. Team and project share one UUID. Existing projects and TF numbers remain intact. Roster changes replace editor grants on that project in the authenticated transaction. Other projects retain explicitly copied grants. Remove a member from the workspace to invalidate their membership ID. Keep the team flag enabled once using managed spaces so roster changes continue to sync.

Private spaces restrict editing to the owner and roster editors. Guests must already belong to the workspace. They can preview numbers, titles and statuses only. In a public space every workspace member gets that preview. Owners can override inherited rules under More → Settings. The six base stages retain their semantics. Cycles use sprint planning, and Triage filters unassigned tickets. Automatic schedules require the separate 0021 rollout below.

From a focused issue title use J/K to navigate, X to select, / to search and Shift+F10 for actions. Ctrl or Command plus Enter expands the editor. The full-page sheet keeps the same revision and draft when resized. Type / on a new description line to choose Markdown formatting. Favorites and recently opened rows are local to this user, workspace, project and browser. They filter accessible results only.

### Team collaboration and resolution rules

Migration 0019 adds team_managers and issue_projects. The workspace owner can promote an editor under People. A workflow manager can also edit team rules in Settings. Removing editor access deletes the delegation. Membership, visibility and project linking stay owner-only.

From a team ticket, choose a linked project and save. One ticket contributes to at most one ordinary project in the workspace. Its original team owns its ID, comments, sprint and permissions. The destination list shows linked issues separately to people with access to both containers. Links confer no grants and are excluded from destination board totals. Test revocation and stale writes in staging before enabling team spaces.

The optional completion rule checks direct blockers and all nested sub-issues after individual or bulk updates inside the transaction. Cancelled descendants are excluded from progress. Cancelled explicit blockers must be unlinked or completed. Reopening a prerequisite does not automatically reopen other issues.

Team triage shows open unassigned tickets. Take issue assigns the current member, the assignee selector routes to another editor, and Decline requires confirmation before cancellation. Cycle windows filter sprints by status and local calendar date. The roadmap groups visible sprints and epics by due month, with undated items last. These views do not schedule automatic transitions.

### Team workflow and planning

Review 0020_issue_lanes before enabling team spaces. It adds nullable lane_id and duplicate_of columns, a same-project duplicate reference, its supporting index and runtime column permissions. Existing rows keep their original stages. A team manager or owner can add up to 12 statuses under Settings. Each maps to a base stage for aggregate reporting. Move issues before removing or remapping an occupied lane.

Team triage opens an issue editor where an unassigned open ticket can be linked to an original in that team and cancelled. Reopening clears the link. Comments remain separate. Close cycle and roll over requires the current sprint revision and all remaining tickets. For over 80 tickets move earlier batches first. Manual cycles need explicit closure. Scheduled cycles use the separate 0021 path. Roadmap offers a three-month timeline, project and type filters, and links to the existing issue editor. One known date becomes a single marker. The timeline date action updates the start and due dates of sprints and epics through the existing project permissions and revision checks. Clear both dates to move the item to Unscheduled. The date action preserves issue fields and does not trigger cycle rollover. Roadmap → Initiatives lists existing initiatives across accessible projects, with target dates, linked-issue progress and links to Project updates. The directory pages by target date, places undated initiatives last and never returns private notes. Records still belong to their original projects.

### Search, document review and delivery trends

In Workspace → Search, type 2–100 characters to search inside work descriptions, comments and documents. The authenticated POST /api/v1/organizations/:org/search accepts a text field. It returns up to 20 excerpts per category after membership and database policy checks. Matches are case-insensitive literal substrings. Comment links open the parent issue. Search scans the current workspace, so measure query cost before scaling to large workspaces.

Documents share the issue formatting toolbar, slash commands and safe text preview. They keep their 8,000-character limit. When another member saves first, compare the latest text, save your work as a separate document or explicitly choose the latest revision as the base and edit before saving. Preview combined edits can join disjoint line changes. Combining leaves an unsaved draft. Concurrent changes to the same span need manual review. Unsaved drafts live in memory. The existing revision checks still apply to the final save.

Project activity displays eight rolling seven-day periods ending at query time. Toggle completed work and points. Reopening does not count as a second completion. The chart depends on recorded events for existing work, so zero may also mean no history was collected. These figures do not reconstruct sprint commitments.

## Project planning and scheduled work

Project Updates uses the existing revision-checked project records. An owner can designate one project lead. Editors can create initiatives, select a lead, set a target date and link up to 30 tickets in this project. The progress count includes every link in the denominator. Only Done counts as complete. Lead assignments confer no permissions. Removed editors display as former editors until reassigned. Older Workers with strict record schemas cannot read these new record kinds. Upgrade readers before saving new records.

Migration 0021_project_schedules is pending review after 0020. It adds an owner-only schedule table, a due index, one cycle series per project and a restricted discovery function. Review its security-definer owner, search path and runtime grants on staging before activation. Keep PROJECT_SCHEDULES_ENABLED false until organizations, workspace teams, issue workflows and team spaces are all enabled with the corresponding schema. No additional cron trigger is needed.

Under Project Settings → Recurring work, owners can schedule up to 12 series per project. Choose daily, weekly, fortnightly or four-week issue creation. Sprint schedules start at one week. The first run creates a dated item. Subsequent cycles close the previous generated sprint if still open and move remaining open issues. A manually closed or cancelled sprint stays untouched. A completed project pauses processing. On resumption only the latest missed occurrence runs. Stopping a series deletes its last 12 run summaries and leaves created work intact.

The five-minute Worker trigger checks up to ten due series per invocation. Delivery can lag under load. Discovery returns only routing fields for schedules whose creator remains the workspace owner. Each job rechecks ownership under the transaction-local identity and workspace lock. The expected occurrence date must still match. The work, rollover and schedule advance commit together. A failure leaves the run due for retry. Monitor failures and backlog before increasing volume. Scheduling uses UTC and the Worker records changes under the authorizing owner.

Staging checks should use two accounts and a disposable database. Verify owner-only access, retries, cancellation, manual sprint changes, paused projects, post-revocation visibility and cron delivery. Automated PGlite checks use a temporary database with simulated authentication.

## Shared triage queues

Review 0022_issue_intake after 0021. The migration adds triage_accepted (false by default) and snoozed_until (nullable) to organization_work_items. A check constraint limits decisions to tickets and prevents simultaneous acceptance and snooze. Column grants use the existing runtime role and project RLS. Review table lock and validation time on staging before rollout.

After migration approval and application, enable ISSUE_INTAKE_ENABLED alongside ISSUE_WORKFLOW_ENABLED and ORGANIZATIONS_ENABLED. The team screen also requires the team flags above. With intake disabled the Worker omits both columns and rejects intake writes. Disabling hides the extra queues and returns to the original unassigned view without erasing decisions.

Both queues use the existing project PATCH items endpoint. Submit the ticket ID and current revision with change.triage set to accept, snooze or restore. An ineligible or stale row rolls the whole selection back. Decisions persist across assignment and closure, but only open unassigned tickets appear in triage. Restore sends a ticket back to Incoming. Acceptance leaves status and ownership unchanged. Snooze lasts 24 hours from database time and expires on refresh or the next successful poll. It does not send a notification. The existing issue activity trigger does not record these decisions.

For staging, open a team queue and the workspace queue as two editors. Accept a backlog issue, verify its unchanged backlog status, restore it from Accepted, then snooze and restore it. Verify a stale revision fails, an outsider cannot act and a preview-only guest cannot read issue details. Confirm the previous UI still works when the flag is off.
