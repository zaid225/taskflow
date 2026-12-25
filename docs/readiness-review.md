# TaskFlow readiness review · 23 December 2026

Scope is the 26 requested modules. Core means the specific requested workflow has local code across its main steps. Partial means a significant step still needs work. Missing means the requested product module has no dedicated implementation. These ratings do not certify a deployed build. A migration number marks a dependency for at least one listed capability.

The deployment preflight confirmed that the connected database matches the hashes and timestamps of all 24 journal entries through 0023. The approved upgrade also refreshed private Broadcast. All 14 new tables have RLS enabled, existing workspace tickets received references and the restricted team schema check passed. Feature activation still depends on hosted bindings and schema. See [activation steps](integration-activation.md) and [private team design](private-teams.md). Automated tests use isolated databases and provider fixtures.

| Module | Local assessment | Next acceptance test or gap |
|---|---|---|
| Organizations | Partial · workspace settings, invitations and switching | Empty projects offer first-issue, team management and invitation actions. Verify with first-time users on mobile and desktop |
| Teams | Partial · 0014, 0018–20 · managed projects, rosters and private previews | Guests already need workspace membership. Local tests cover guest removal and private transitions. Verify live revocation across clients |
| Projects | Core · 0016 · leads, milestones and health records | Verify reassignment after lead removal and stale revision handling |
| Issues | Core · 0014, 0018, 0021 · workspace and team numbers, recurrence | Test simultaneous creates and retry a scheduled occurrence |
| Sub-issues | Core · nested ticket relationships and descendant progress | Test cancellation and reopening through bulk changes |
| Dependencies | Core · visual map, cycle checks and optional resolution rule | Test concurrent completion and prerequisite changes |
| Labels | Core · 32 grouped definitions with descriptions and seven colors | Check already-applied labels during renames |
| Statuses | Partial · 0020 · 12 custom lanes mapped to six stages | Verify lane-specific filters and reporting across every view |
| Kanban | Core · grouped board, swimlanes and drag changes | Verify keyboard and touch movement under filters |
| Sprints | Partial · 0021 · UTC schedules and rollover | Manual and scheduled rollover closures can snapshot final scope and points with migration 0026. Migration 0027 adds start commitments and net scope change counts. Migration 0028 adds an assignment and rollover timeline. Hosted verification remains open |
| Roadmap | Partial · three-month view, project initiatives via 0016 | The hosted timeline supports revision-checked sprint and epic date edits. The hosted workspace directory lists existing project initiatives with scoped progress. Multi-project initiative ownership and drag scheduling remain open |
| Inbox | Partial · comment feeds, read state and local snooze | Verify private live delivery and durable snooze across devices |
| Notifications | Partial · preferences, due reminders and browser push | Test two devices and add email with opt-out and retries |
| Documents | Partial · Markdown, revision conflict handling and history via 0014 | Shared Markdown editor supports lists, quotes, inline styling, and slash commands. Opt-in revision publishing uses private Broadcast with polling fallback and merges non-overlapping edits, including independent changes on the same line. Overlaps remain manual. Private editor presence is available behind a build flag and requires the optional Supabase authorization script. Same-revision cursor line indicators are implemented. Device-only drafts support recovery after a lost save response. Inline carets, per-keystroke sync and an offline write queue remain open |
| Comments | Partial · replies, mentions and follows | Workspace issue comments and replies share the Markdown editor and preserve mentions. Reactions use additive migration 0024 and an opt-in Worker flag. PNG attachments reuse private issue storage. Additional file types and upload cleanup remain open |
| Saved views | Partial · 0015 · published project layouts | Workspace directory supports server-side search and cursor pagination with saved-ID links. Owner-only updates compare revisions. Hosted editing requires migration 0025 and the Worker flag |
| Search | Partial · authorized project text, comments and documents | Workspace search queries authorized project titles, issue and planning titles, team keys, labels, document text and comments. Results support category navigation up to 10 pages of 20. Workspace issue lists also support persistent display preferences. Benchmark search in large workspaces and consider indexed search when justified |
| Triage | Partial · 0022 · accept, snooze, restore, assign, decline and mark duplicates | Title rules can assign the workspace owner. Verify intake audit entries under 0023 and test cross-team routing with live Clerk sessions. Local routing supports title and label matches |
| Automations | Partial · priority rules and recurring work via 0021 | General triggers, conditions, actions and run history |
| GitHub | Partial · App authorization, issue import, manual two-way issue state sync and review reads | Signed webhook currently acknowledges without synchronizing. Deduplicate and process events |
| AI Planning | Partial · local proposals and explicit approval | The local planner reports the selected OpenRouter model. Gemini live output, distributed budgets and hosted access still need verification |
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


## Hosted release · 23 December 2026

[TaskFlow](https://taskflow.zaidansari2249.workers.dev/) served Worker version `6c373b30-ddfb-4728-a1df-05e89ce1756c` for the workspace layout release. The previous version was `6e614273-af79-429b-9ba1-f3d5f1c1ae81`. The build includes workspace issue display preferences, paginated search, document editing and recovery updates, and the annual checkout review layout. Hosted binding names, types and visible configuration matched the prior version. The Clerk publishable key matched the previous frontend and the build scan found zero matches for locally configured secret values.

Release checks passed for 277 automated tests, lint, TypeScript, the release build, the local Worker smoke test and the Wrangler dry run. The hosted smoke test verified the new entry asset, SPA deep links, the health endpoint, the push service worker and unauthenticated rejection for tasks, profile, workspaces, billing, search and MCP. Live authenticated persistence, private Broadcast delivery and browser push delivery require separate verification.

The read-only database preflight confirmed the checked-in migration hashes through 0023. Migrations 0024–0028 remain pending. Their Worker feature flags are absent in this release. They cover comment reactions, editable shared-view revisions, cycle closing snapshots, start commitments and cycle scope events. The document presence authorization script and its client flag are also a separate activation step. No migrations or secret changes were made for this deployment.

The roadmap date editor was subsequently deployed as Worker version `d80964d1-2ea5-42f8-9e69-d329b9bc62f7`. The hosted homepage, sign-in, roadmap deep link and new asset passed smoke checks. The date endpoint returned 401 without a session. Signed-in production writes were not exercised.

The Initiatives directory was deployed as Worker version `a0c8244f-c44a-434e-b765-8dfbe84904ba` from source commit `dac9980`. The hosted bundle matched the validated workspace asset. The Initiatives deep link, health endpoint and push script returned 200. The task, initiatives and roadmap dates endpoints returned 401 without a session. Worker binding metadata matched the previous version. The release passed 281 automated tests, lint, TypeScript, the build and the Worker smoke test. Signed-in production reads and writes still need live verification. Migrations 0024–0028 were included in source and remain unapplied.

### Remaining implementation and activation

1. **Tenant and collaboration acceptance.** Verify team membership and guest removal, issue visibility after revocation, custom lane behavior, recurrence, triage and search with multiple real Clerk sessions. Verify Realtime and push on separate browsers. These flows have source and automated coverage with varying scopes.
2. **Additive database features.** Rehearse 0024–0028 as a separate release, then enable one feature at a time after schema approval. Verify private reactions, shared-view revision conflicts and cycle history against real roles.
3. **Provider integrations.** GitHub App authorization and manual issue sync exist. Durable, deduplicated webhook processing and unattended sync are unfinished. Hosted AI planning needs provider activation with distributed quotas. MCP uses short-lived manual read grants with live authorization checks. Managed client authorization and refresh are unfinished. Hosted Razorpay checkout still requires production configuration and test payments, renewal and webhook reconciliation.
4. **Product features.** Add multi-project initiative ownership and drag scheduling, broader automation rules and run history, richer analytic metrics, customer-facing intake, release publishing, and wider audit coverage. Extend documents to per-keystroke collaboration and notifications to email if needed.
5. **Sync and operations.** Add durable offline writes with revision and idempotency checks, a resumable change feed, provider outbox delivery, and staging load and failover verification. Keep payment and permission changes online.

## Application audit · 24 December 2026

All 26 hosted HTTP checks passed. These covered the SPA shell on 21 entry points, API health, and signed-out rejection for tasks, profile, organizations and billing. Chrome also rendered the public demo, sign-in and signup at 390px and 1440px without horizontal overflow. Opening the Board while signed out redirected to sign-in at both widths. Signed-in navigation, persistence and provider behavior still need authenticated browser checks.

The local application now shows a recovery screen if a lazy page fails to load or a page throws while rendering. Reload retries the current address with a fresh page load. The dashboard link also performs a fresh load. Recovery can discard unsaved form state that has no draft storage.

The workflow priorities remain authenticated workspace switching and membership revocation, fully verified issue and cycle flows, private document collaboration and notifications, and provider activation. Hosted checkout requires Razorpay configuration and a sandbox purchase. Automatic inbound GitHub sync has local implementation and isolated database coverage. It remains disabled pending staging verification and approval of migrations 0029–0030. Automatic outbound sync remains open.

## Hosted release · 25 December 2026

[TaskFlow](https://taskflow.zaidansari2249.workers.dev/) now serves Worker version `78773832-f4dc-4349-b20d-239d982505b5`. The preceding version is `a953a3c5-31be-4cf7-964b-1d86a1ea1850`. This release ships the compact workspace sidebar, dedicated settings navigation, project-scoped Reviews entry, full issue layout, inline status and priority, and keyboard row actions with filtered-list restoration.

All 304 automated tests, lint, TypeScript, the release build, local Worker smoke test and Wrangler dry run passed. Hosted checks verified that authentication, settings, Reviews and issue deep links serve the new SPA bundle, the health endpoint and push worker respond, and protected APIs return 401 without a session. Production binding metadata matched the preceding version. No migrations ran. GitHub automatic sync remains disabled and hosted Razorpay still needs its bindings. Signed-in writes, Realtime delivery and checkout were outside these smoke checks.
