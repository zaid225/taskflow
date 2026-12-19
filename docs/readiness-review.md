# TaskFlow readiness review · 17 December 2026

Scope is the 26 requested modules. Core means the specific requested workflow has local code across its main steps. Partial means a significant step still needs work. Missing means the requested product module has no dedicated implementation. These ratings do not certify a deployed build. A migration number marks a dependency for at least one listed capability.

The connected database now matches the hashes and timestamps of all 24 journal entries through 0023. The approved upgrade also refreshed private Broadcast. All 14 new tables have RLS enabled, existing workspace tickets received references and the restricted team schema check passed. Hosted flags and deployment remain separate. See [activation steps](integration-activation.md) and [private team design](private-teams.md). Automated tests use isolated databases and provider fixtures.

| Module | Local assessment | Next acceptance test or gap |
|---|---|---|
| Organizations | Partial · workspace settings, invitations and switching | Guide a new owner through team creation and first issue |
| Teams | Partial · 0014, 0018–20 · managed projects, rosters and private previews | Guests already need workspace membership. Local tests cover guest removal and private transitions. Verify live revocation across clients |
| Projects | Core · 0016 · leads, milestones and health records | Verify reassignment after lead removal and stale revision handling |
| Issues | Core · 0014, 0018, 0021 · workspace and team numbers, recurrence | Test simultaneous creates and retry a scheduled occurrence |
| Sub-issues | Core · nested ticket relationships and descendant progress | Test cancellation and reopening through bulk changes |
| Dependencies | Core · visual map, cycle checks and optional resolution rule | Test concurrent completion and prerequisite changes |
| Labels | Core · 32 grouped definitions with descriptions and seven colors | Check already-applied labels during renames |
| Statuses | Partial · 0020 · 12 custom lanes mapped to six stages | Verify lane-specific filters and reporting across every view |
| Kanban | Core · grouped board, swimlanes and drag changes | Verify keyboard and touch movement under filters |
| Sprints | Partial · 0021 · UTC schedules and rollover | Capture cycle-start commitments, changes and final scope |
| Roadmap | Partial · three-month view, project initiatives via 0016 | Cross-project initiatives and date edits on the timeline |
| Inbox | Partial · comment feeds, read state and local snooze | Verify private live delivery and durable snooze across devices |
| Notifications | Partial · preferences, due reminders and browser push | Test two devices and add email with opt-out and retries |
| Documents | Partial · Markdown, revision conflict handling and history via 0014 | Opt-in revision publishing and refresh implemented. Presence and live character merging remain open |
| Comments | Partial · replies, mentions and follows | Reactions, formatted replies and file permissions |
| Saved views | Partial · 0015 · published project layouts | Workspace discovery and conflict-safe updates |
| Search | Partial · authorized project text, comments and documents | Paginated project issue search covers title, team key, status and priority. Workspace-wide results still need broader entity coverage and benchmarks |
| Triage | Partial · 0022 · accept, snooze, restore, assign, decline and mark duplicates | Title rules can assign the workspace owner. Verify intake audit entries under 0023 and test cross-team routing with live Clerk sessions. Local routing supports title and label matches |
| Automations | Partial · priority rules and recurring work via 0021 | General triggers, conditions, actions and run history |
| GitHub | Partial · App authorization, issue import, manual two-way issue state sync and review reads | Signed webhook currently acknowledges without synchronizing. Deduplicate and process events |
| AI Planning | Partial · local proposals and explicit approval | Verify Gemini output, distributed budgets and hosted access |
| Analytics | Partial · 0017 · eight weekly windows, points and completion data | Measure team velocity against committed scope and disclose missing history |
| Billing | Partial · owner checkout, invoice export and provider checks | Signed subscription receipts under 0023 need live renewal and replay tests. Add refunds and disputes |
| Audit logs | Partial · owner-only metadata log under 0023 | Record access, role, integration, billing and configuration changes with retention controls |
| Customer requests | Partial · 0016 · linked internal requests | Customer identity, intake, deduplication and follow-up |
| Releases | Partial · 0016 · linked releases and changelog text | Generate reviewed release notes and distribute with explicit visibility |

## Release sequence for new environments

1. Rehearse 0014–0017 on an isolated copy. Enable WORKSPACE_TEAMS_ENABLED there. Validate roster changes, number allocation, document history, shared views and records. Apply only with separate approval. Upgrade strict record readers before writing new record kinds.
2. Rehearse 0018–0020 together, then enable TEAM_SPACES_ENABLED with organizations and issue workflow enabled. Use owner, editor, guest and outsider sessions. After removing access, test direct links, search, exports, notifications, cached views, project contributions and MCP. Clear revoked data and deny subsequent requests. Keep roster synchronization running after adoption.
3. Rehearse 0021 separately with PROJECT_SCHEDULES_ENABLED. Simulate duplicate cron runs, missed dates and partial failure. Require one occurrence per schedule and date. Track oldest due run and failures. Pause dispatch if the backlog grows.
4. Keep the React client, Hono Worker and PostgreSQL together. Use a transactional outbox for outbound events and a unique provider delivery ID for webhook retries. Verify signatures before enqueueing. Check tenant permissions again at execution. Add bounded retries, failure inspection and replay tests. Measure latency, error rate and query cost per route without logging sensitive payloads.
5. Before paid rollout, test entitlement expiry, duplicate and out-of-order webhooks and provider reconciliation. Keep core issue tracking affordable. Cap storage and automation usage per workspace. Reserve AI budget before generation and reconcile actual token use. Enforce limits across Worker instances. A per-process counter cannot enforce a commercial budget.

## Provider checks

OpenRouter accepted a key metadata request. The model was unset and the local gate was off. A low-cost candidate from the [model catalog](https://openrouter.ai/api/v1/models) is [Gemini 2.5 Flash Lite](https://openrouter.ai/google/gemini-2.5-flash-lite). Use OPENROUTER_PLANNING_MODEL and AI_PLANNING_ENABLED as described in [local planning](ai-planning.md). Verify the model still accepts the schema and privacy restrictions before release. No inference was performed.

See [module notes](linear-modules.md) and [annual billing](annual-billing.md). Comparison references include Linear's [private teams](https://linear.app/docs/private-teams), [triage](https://linear.app/docs/triage), [cycles](https://linear.app/docs/use-cycles), [custom views](https://linear.app/docs/custom-views) and [GitHub](https://linear.app/docs/github).

### Private Broadcast installation

On 17 December 2026 the connected database reported four personal ticket policies, two enabled personal discussion triggers and 21 enabled workspace refresh triggers after installation. That initial check preceded the approved upgrade through 0023. The new total is 36 workspace refresh triggers plus two personal ticket triggers. No publication changes were needed. The updated client still requires deployment and live two-session verification. See [workspace Realtime](workspace-realtime.md).
