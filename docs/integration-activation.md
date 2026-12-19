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
