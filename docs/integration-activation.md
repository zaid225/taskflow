# Integration activation

## Team rollout

Use an isolated staging database first. Review 0014–0022 and 0023 separately. Drizzle migrate processes all pending entries, so use a journal and migration directory limited to the approved range. Never point the migration command at the full directory with only partial approval.

Run `node scripts/team-preview.mjs --check` using development Worker bindings in root .dev.vars. This tests runtime permissions and schema availability with verify-full and a read-only transaction. It does not verify migration hashes. After staging is ready, `npm run dev:teams` repeats that check and opens the development app against that same database. Edits in the app are real writes. Use a staging URL. The launcher enables local request handling for rosters, private team spaces, custom lanes and intake. It does not enable scheduled dispatch or change production.

For a separately approved hosted release, enable ORGANIZATIONS_ENABLED, ISSUE_WORKFLOW_ENABLED, WORKSPACE_TEAMS_ENABLED, TEAM_SPACES_ENABLED and ISSUE_INTAKE_ENABLED together after migration. Verify a guest cannot edit and that removal denies subsequent reads. Upgrade strict settings readers together before saving routing rules. The first matching title phrase sets priority and optionally assigns the workspace owner. Separate owner-configured routing rules can direct newly composed issues to a writable team after the author reviews the destination.

## Audit and billing

0023 installs owner-readable workspace_audit, change triggers, restricted billing_receipts and a narrow subscription check function. Triggers begin at installation, even with the API disabled. No history is backfilled. Audit rows include the actor where available, timestamp, operation, table and target where available. No document body, invitation code or webhook payload is copied. Read the newest 50 events in workspace settings and page back. Review retention before rollout.

After 0023 set WORKSPACE_EVENTS_ENABLED=true. Configure a distinct RAZORPAY_WEBHOOK_SECRET in the Worker and Razorpay test dashboard. Subscribe to subscription lifecycle events at POST /api/v1/webhooks/razorpay. Use separate secrets per mode. TaskFlow checks the raw signature, filters the configured plan, fetches the current subscription and records one receipt per signed body and mode for matching local subscriptions. Replays can repeat the provider read. Billing access still requires owner authorization and fresh provider verification. Receipts never confer access. Recheck provider events that arrived before subscription attachment. Refunds, missed deliveries and disputes still require reconciliation outside TaskFlow.

## Documents and repositories

Open an existing workspace document in two sessions. Choose Edit document and Co-edit. Valid edits publish after 2.5 seconds idle. Foreground editors check every four seconds. Clean drafts follow new revisions. Concurrent changes pause publication for review and manual merging. Wait for confirmation before leaving. No offline queue, cursor sharing or character streaming is available.

GitHub App installations need Issues read/write to push. Reauthorize after permission changes. In a project, import an issue, open GitHub and compare a linked issue. The workspace owner must also administer the selected repository. Pull maps closed to Done and open to To Do when states disagree. Push maps Done and Cancelled to closed and all other stages to open. Confirm the direction. The server rechecks state and revision. A concurrent GitHub change after that check can still race a write. Titles, review decisions and comments are not synchronized. No background event writes.

## AI and project access

With OPENROUTER_API_KEY configured server-side, `npm run dev:gemini` opts into the Gemini 2.5 Flash Lite profile on loopback. Starting the server does not run inference. Submitting a brief can incur charges. To choose a different model, use regular development with AI_PLANNING_ENABLED=true and OPENROUTER_PLANNING_MODEL. AI_REQUESTS_PER_MINUTE accepts 1–5 per user and AI_MAX_OUTPUT_TOKENS accepts 512–4000. Defaults are 5 and 4000. The existing global window and concurrency limits are per Worker isolate. Use durable budget reservations before hosted inference.

Set MCP_GRANT_SECRET to 32 random bytes encoded as 64 hex characters in Worker secrets. In Project → MCP copy the URL and issue a temporary token for a trusted client supporting HTTP bearer headers. Send it only to that exact URL. Do not save tokens in source or logs. Grants expire after 15 minutes. The Worker checks the linked Clerk session on every request and checks current project access under RLS. Signing out revokes session access. Rotating the secret invalidates all grants. This is read-only manual token provisioning without OAuth discovery or automatic refresh.

## Verification

Run npm test, npm run lint, npm run build:release and npm run test:worker. Provider tests use fixtures. Exercise cross-account isolation, simultaneous saves, GitHub state changes, token revocation and duplicate signed billing deliveries on isolated staging before enabling hosted features.

### Hosted integration acceptance

Use an isolated Worker origin and database, a GitHub App installation on a disposable repository, two Clerk test accounts, and a Razorpay Test Mode plan. Confirm the target and review the pending migrations before deployment. Keep production sync flags and billing settings independent.

Check the staging billing inputs locally with `npm run check:integrations -- --staging`. Add `--verify-plan` to confirm the plan through one read-only Razorpay API request. The check reads the ignored `.dev.vars.staging` file and requires Test Mode plus webhook configuration. It reports configuration status only. Cloudflare reads its own bindings, so confirm those separately when provisioning the Worker.

The named Cloudflare environment builds the `taskflow-staging` Worker. Its Hyperdrive list is explicitly empty until an isolated Supabase project and Hyperdrive binding are available. Set the staging Clerk publishable key and staging Supabase public configuration in the ignored `.env.staging.local`. Use `CLOUDFLARE_ENV=staging VITE_ORGANIZATIONS_ENABLED=true npx --no-install vite build --mode staging` to build the staging bundle. Before deploying that bundle, confirm its generated Worker name and Hyperdrive ID and provision the staging Worker secrets separately. [Cloudflare Vite environments](https://developers.cloudflare.com/workers/vite-plugin/reference/cloudflare-environments/)

1. **GitHub.** Apply the approved journal through 0030 on staging and enable both GitHub sync flags there. Link a repository as its GitHub administrator and TaskFlow workspace owner. Import a test issue, close and reopen it on GitHub, and check Sync activity after the scheduled run. Redeliver the close event after reopening to check stale delivery handling. Remove the repository from the installation, verify the binding disappears, and verify another linked repository still works.
2. **Private teams and documents.** Sign in as the owner and an invited member in separate browser profiles. Open the same private-team issue in both and a workspace document shared by both. Confirm a saved document revision reaches the member and verify whether the update arrived over Realtime or polling. Revoke private-team access with the member's issue still open. Verify a fresh issue request is denied and subsequent private changes do not arrive after revocation. Separately revoke the member's workspace access and verify the shared document becomes inaccessible.
3. **Razorpay.** Set `RAZORPAY_MODE=test` and supply the matching `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_PLAN_ID` and `RAZORPAY_WEBHOOK_SECRET` through the staging Worker bindings. Enable `WORKSPACE_EVENTS_ENABLED` once the approved schema is present. Register the test webhook at `/api/v1/webhooks/razorpay` on the staging origin. Complete a ₹12 sandbox checkout and confirm that Razorpay delivers the subscription payment event, TaskFlow records it, and the billing page verifies the paid cycle. Redeliver the event and check that the receipt count stays unchanged. [Razorpay subscription webhooks](https://razorpay.com/docs/webhooks/subscriptions/)

## Workspace issue comment reactions

Migration `0024_issue_comment_reactions.sql` adds a reaction table only. Its policies inherit issue comment visibility and restrict add/remove to the verified actor. The composite key makes repeated requests idempotent. Apply it with separate database approval, then set `ISSUE_REACTIONS_ENABLED=true` on the Worker. Verify that two authorized editors see shared totals, can remove only their own reaction, and lose access after project access is removed. Other viewers receive updates through discussion polling. Keep the flag disabled while the schema is unavailable.

Workspace issue comments and replies can attach PNGs when `ISSUE_IMAGES_ENABLED` and the existing private issue bucket are configured. Files use the issue's private access scope. The comment stores a reference after posting. Uploads happen before posting, so abandoned drafts can leave unreferenced files. The existing 1 MB and 2048-pixel limits apply. No new bucket or migration is needed for comment attachments.

### Editing published views

Migration `0025_shared_view_revision.sql` adds a revision with an initial value of 1 to existing project views and grants column-limited updates protected by owner-only RLS. It leaves each view ID, name and layout intact. Apply it with separate database approval before enabling `SHARED_VIEW_EDITING_ENABLED=true` alongside workspace teams. Existing publishing and reading work with the flag off. To verify, open the same shared view in two owner sessions, save different layouts, and confirm that the stale save is rejected. Check that an editor can still open the view and cannot update it.

### Cycle history

After separately approving and applying `0026_cycle_closures.sql`, set `CYCLE_HISTORY_ENABLED=true` for the Worker. Cycles and Sprint planning show up to 25 newly recorded rollover closures with completed, carried-over and cancelled issue and point totals. The snapshot and rollover commit together. The history is append-only for the runtime role and inherits the project access boundary. Earlier closures and manual status-only changes have no snapshot, and cycle commitments are not recorded at start. Verify both a manual and scheduled rollover in staging and confirm an unauthorized user cannot read the records.

### Cycle commitments

Approve and apply `0027_cycle_commitments.sql` separately before enabling `CYCLE_COMMITMENTS_ENABLED=true`. Starting a planned cycle captures its assigned issue IDs and point total once. Scheduled cycles capture their starting scope after rollover. Active cycle reports show how many issues have entered or left the original scope. When cycle history is also enabled, the closing snapshot preserves those counts. Cycles already in progress when the feature is enabled lack a baseline. These counts compare two points in time and do not record each assignment event.

### Cycle scope timeline

Approve and apply `0028_cycle_scope_timeline.sql` separately before setting `CYCLE_SCOPE_TIMELINE_ENABLED=true`. The project cycle page shows the 50 latest recorded sprint assignments and rollovers, with a cycle filter over those results. Changes are recorded in the same transaction as the assignment. Repeated assignments to the same cycle and epic-only changes produce no entry. The append-only table inherits project access. Earlier assignments and deletions that occur outside the assignment workflow have no entries.
