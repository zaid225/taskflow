# TaskFlow module review

The comparison covers selected public product documentation. It does not cover every Linear screen or an authenticated Linear tenant. TaskFlow retains its personal task space and separate shared projects.

| Module and reference | TaskFlow implementation | Further work |
| --- | --- | --- |
| [My issues](https://linear.app/docs/my-issues) | My work lists assigned tickets from accessible projects. Search by title or project, include done, open the shared sheet. | Followed and created-by-me lists, focus ranking |
| [Inbox](https://linear.app/docs/inbox) | Latest 50 comments by others across accessible work, private read receipts with local fallback, mark all read, snoozing, mentions and optional following | Durable notification events and delivery preferences |
| [Triage](https://linear.app/docs/triage) | Open unassigned tickets with direct links for assignment | Dedicated intake state, accept, decline and routing rules |
| [Projects](https://linear.app/docs/projects) | Project switching, editors, progress, owner report | Project leads, project updates and health history |
| [Issues](https://linear.app/docs/creating-issues) | Properties, labels, comments, revisions, links, assignment, Markdown preview, display columns and optional nested tickets, prerequisites and extra stages | Team-specific workflow definitions and issue identifiers |
| [Templates](https://linear.app/docs/issue-templates) | Empty issue descriptions accept four editable presets | Workspace-managed templates and required fields |
| [Custom views](https://linear.app/docs/custom-views) | Local List and Board filters, sort choices and named views | Server-synced shared views and cross-device preferences |
| [Initiatives](https://linear.app/docs/initiatives) and [updates](https://linear.app/docs/project-updates) | Roadmap lists accessible sprints and epics by date | Initiative hierarchy, recurring updates, interactive timelines |
| [Teams](https://linear.app/docs/teams) | Organization owner and explicitly granted project editors | Independent teams, team policies and guests |
| [GitHub](https://linear.app/docs/github) | Public issue snapshots and pull request browsing, optional private review polling | Private GitHub App installation, branch association and verified event synchronization |

## Suggested delivery order

1. Prove multi-account isolation and [annual checkout](annual-billing.md) on staging. Verify project switching and editor revocation on mobile and desktop.
2. Add stable issue identifiers, custom statuses and recurring issues. Preserve old status meanings during any migration.
3. Add durable notification events and a proper intake queue. Keep read state private to the recipient.
4. Add shared templates, saved views and initiative updates with owner-controlled permissions.
5. Add GitHub App installation and signed webhooks with replay protection and explicit project mapping.

Each database or deployment step needs separate approval.

## Workspace navigation and screenshots

The supplied screenshots informed the inset workspace, compact navigation, issue grouping, properties panel and split inbox. Open My work for searchable All projects, All issues, Labels, Triage and Roadmap. Project completion divides finished tickets by all visible tickets, excluding epics and sprints. Labels count matching tickets across accessible projects. Selecting a label includes completed issues. Edit labels on individual issues. Label colors are derived from names. Group by status can be turned off for global sorting.

People filters current member IDs and roles. The organization directory does not expose personal profile or email data. The inbox syncs read markers for the latest 50 comments. Local markers can be synced manually after failures. Public GitHub pull requests open on GitHub for review. AI Planning Studio offers editable brief examples with the existing provider and consent controls. See [Workspace tools](workspace-tools.md) for shared notes, label groups, lane names and ticket priority automation. Scheduled jobs and two-way review sync remain outside this implementation.

## Incremental delivery

| Area | Available locally | Remaining |
| --- | --- | --- |
| Issues | Search by full ID or TF shorthand. Full UUID links remain authoritative because prefixes may collide. | Sequential team identifiers, durable dependencies, recurring issues and synced views |
| Collaboration | Snooze a comment until 9 AM tomorrow on this browser. Only the latest 50 comments are loaded. | Durable reminders, attachments, mentions and simultaneous editing |
| Planning | Remaining points, unestimated and unassigned counts per sprint or epic, confirmed sprint rollover and local capacity limits | Shared capacity, milestones, leads and releases |
| Developer tools | Copy a suggested branch name from issue details | Private GitHub App, verified two-way sync and hosted MCP |
| Automation | Duplicate warning for matching normalized titles of the same type in the current project | Scheduled rules and agent-driven triage |
| Billing | Export loaded invoice amounts and timestamps without receipt links | Webhook reconciliation, refunds and subscription administration |

## Workspace layout

The expanded sidebar provides direct destinations for issues, triage, projects, roadmap, labels and documents. Settings include role-dependent rules and billing. The organization switcher shares the settings logo. Inline tabs remain available on mobile, when collapsed and while organization discovery is unavailable.

## Sharing and sprint capacity

Copy view link includes the project UUID, filters, sorting, grouping and List or Board mode. Treat the link as potentially sensitive. Search terms are included after confirmation and may appear in browser history or HTTP logs. The recipient must already have project access. The URL captures filter choices, not the underlying records. Opening a link does not overwrite saved views. Invalid layouts fall back to the default list.

In Backlog → Sprints, expand Sprint capacity to set a personal point limit for each sprint. This preference is scoped by account, organization, project and sprint in the current browser. Allocation includes completed tickets and excludes missing estimates, which are counted separately. Limits are advisory.
