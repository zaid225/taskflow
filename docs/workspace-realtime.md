# Workspace inbox with Supabase Realtime

TaskFlow watches the active organization while the signed-in app is mounted, including when the mobile sidebar is closed. A badge counts unread, unsnoozed comments among the 50 most recent comments from others in accessible projects. Open Inbox to filter mentions or followed issues, mark comments read, snooze or mute in-app alerts on this browser for this account and organization.

## Delivery and access

The optional SQL in [taskflow-workspace-realtime.sql](../scripts/sql/taskflow-workspace-realtime.sql) sends a private, empty Broadcast after a comment or reply is inserted to the owner and project editors except the author. A read receipt wakes the reader's other sessions. Project or organization removal signals the affected account to recheck access. No comment body travels through the socket. Topic names contain organization and Clerk IDs. Keep transport logs private.

Realtime checks membership and the Clerk subject on channel join. Restrictive policies reserve the inbox prefix even alongside permissive policies. Clients cannot broadcast to that prefix. Realtime authorization can be cached, so recipients are resolved at write time. TaskFlow treats every message as a refresh hint. The Worker independently verifies Clerk identity and database access for the inbox and open discussion. No table replication or browser database grants are needed.

The app coalesces signals for 250 ms, refreshes on subscription and checks the inbox every 30 seconds in the foreground. Live indicates channel subscription only. Existing comments on first load do not trigger alerts. Missed events can fall outside the latest 50. The legacy discussion feed covers comments only. See the optional persistent notifications below for additional events and background push. Multiple active tabs may each show a toast. Each receipt currently sends a signal, so measure bulk reads and large projects before rollout.

## Activation checklist

1. Use a staging project with organization migrations through 0012. Configure [Supabase third-party Clerk auth](https://supabase.com/docs/guides/auth/third-party/clerk) for the same Clerk instance as TaskFlow and verify the authenticated role claim. Keep Clerk as the identity provider.
2. Review [Realtime authorization](https://supabase.com/docs/guides/realtime/authorization) and [private Broadcast](https://supabase.com/docs/guides/realtime/broadcast). Check RLS on realtime.messages, other applications and any existing policies. Disable public channels after assessing that project-wide change. Check trusted JWT issuers for subject collisions.
3. After explicit approval, have the database administrator install the linked SQL once. It adds one private schema, three functions, four policies on realtime.messages and four triggers. It requires Supabase's realtime.send function. It is separate from the Drizzle journal and the personal ticket script.
4. In the local Vite environment set VITE_ORGANIZATIONS_ENABLED=true, VITE_SUPABASE_URL to the HTTPS project root on supabase.co, VITE_SUPABASE_PUBLISHABLE_KEY to the public sb_publishable_ key and VITE_WORKSPACE_REALTIME_ENABLED=true. Restart Vite or rebuild. Never use the storage endpoint, service role or a secret key. Leave the flag off for polling alone.
5. Test with two accounts sharing a project and a third without access. Check comments, replies, mentions, read sync on a second device, mute, revoked access, account switching, disconnect and reconnect. Confirm private channel denial for another user's topic. Verify delivery even if the channel shows Live.
6. To revert the client to polling, rebuild with the flag false. Installed triggers still emit signals until separately removed by the administrator.

## Persistent issue notifications (0013, separate approval required)

With both alert flags enabled, Inbox opens Notifications. Discussions still shows the existing conversation feed, including older comments. Notifications starts with new events after the migration. Each history page contains up to 50 events with independent read state. The sidebar counts the newest page only. Filters operate on the displayed page. Per-browser snooze and in-app mute do not suppress remote push.

- Assigning or reassigning a ticket alerts the new and previous assignee, excluding the person making the change.
- Status (including stage) and priority changes reach the current assignee and followers with current project access. Self-generated changes are excluded.
- A direct mention takes precedence over a reply to your comment, then an ordinary comment. These are mutually exclusive categories. Only project viewers other than the author receive events.
- Every five minutes the Worker checks for open tickets due on the current India calendar date. Up to 500 reminders are inserted per run, once per ticket, assignee and date. No reminder is generated for an unassigned, done or cancelled ticket. A reminder can arrive shortly after midnight.
- Preferences control future event creation by workspace and signed-in account. Stored history survives changes to preferences. Revoked project access hides history. Deleting a parent issue cascades to its alerts. Comment previews retain up to 160 characters. Establish retention and erasure rules before general availability.

### API and database

All routes below use the existing /api/v1/organizations/:org/notifications prefix and verified Clerk session. GET lists events with an optional before UUID. POST /read accepts up to 50 IDs. GET and PUT /settings read and save the muted category list. POST /push/check, /push/enable and /push/disable use the current browser endpoint. The browser cannot supply the recipient. The Worker uses transaction-scoped identity and RLS. No public scheduler endpoint exists.

Review [0013](../drizzle/0013_issue_alerts.sql) before authorizing execution. It creates issue_alerts, alert_preferences and push_devices with RLS, recipient and workspace checks, event triggers and limited scheduler functions. Existing task and project rows are untouched. Triggers begin collecting events at migration time even with flags off. They run synchronously inside issue transactions, so test write latency in staging. The private signal function from the preceding installation enables instant refreshes. Polling continues without it. Only the trusted Worker database role can invoke the dispatch functions among application roles. Its cross-user claim function returns delivery endpoints for scheduled work. Keep those capabilities out of HTTP responses and logs.

### Local checks and browser management

Run `npm run check:notifications` from the project root. It checks local flags, the direct database host against the Supabase client URL, the publishable key format and the VAPID contact and key pair. It returns a nonzero exit code for incomplete configuration, including optional Realtime. It makes no network requests. A passing check does not verify hosted secrets, Clerk integration or delivery.

Inbox → Preferences shows how many browser registrations belong to your account in this workspace. Choose **Disable on all browsers** and confirm to revoke them, including on a lost device. This works even from a browser without push support. The Worker accepts POST /push/disable-all under the notifications prefix with only `{"confirm":true}`. It removes your registrations for this workspace while preserving history, category settings and other workspaces. A notification already in transit may still arrive. Re-enable push on each browser you want to keep.

### Deployment checklist

1. After approval apply migration 0013 to an isolated environment first. Use the established database migration procedure. Run the suite and verify two accounts in different projects, revocation, same-day reminders, reconnects and cross-device read sync.
2. Set ISSUE_ALERTS_ENABLED=true on the Worker and VITE_ISSUE_ALERTS_ENABLED=true at frontend build time, alongside existing organization flags. Configure private Realtime as described above. The new five-minute cron in wrangler.jsonc is inert without the Worker flag. To pause delivery disable the Worker flag and switch the frontend flag off for legacy inbox access.
3. For optional push supply a matching P-256 VAPID key pair. VAPID_PUBLIC_KEY is the uncompressed 65-byte public point and VAPID_PRIVATE_KEY is the 32-byte private scalar, both unpadded base64url. VAPID_SUBJECT is a public mailto contact or HTTPS support URL without credentials, query parameters or fragments. Push providers receive this contact in the signed request. Store secrets only in Worker bindings. Keep the same keys across deploys. Never log private keys or subscription URLs.
4. On HTTPS open Inbox → Preferences → Enable push. Permission is requested only on a user click. Send an event from a second user, leave it unread, wait for a scheduled run and verify the generic notification opens the authenticated inbox directly for a single workspace or the workspace picker for multiple workspaces. Disable push before sharing the device. Push registrations survive sign-out. Disable removes this workspace registration while preserving other workspace subscriptions.

The scheduler groups unread events per registration, checks current access, leases 25 destinations per run and sends at most four requests concurrently. It skips events older than 24 hours, retries transient errors up to five attempts and drops expired endpoints on 404 or 410. Delivery is best effort. No issue data is sent to push gateways. The current allowlist accepts supported Google, Mozilla and Apple endpoint formats. Other browser endpoints, automatic subscription rotation, timezone customization and email are outside this release. A signed push request does not prove delivery to a device.

### Troubleshooting delivery

When private Realtime is configured, the inbox retries on browser reconnect or after a minute without a subscription. Use **Reconnect live updates** to retry sooner. Foreground polling continues every 30 seconds. Without a publishable key the app stays on polling.

After enabling push, choose **Preview on this browser** to check local notification display. This uses the installed service worker directly. It does not exercise the scheduler, VAPID signature, push gateway or private channel. Verify those separately with two signed-in accounts and an unread event.

### Testing the push provider

In Inbox → Preferences, enable push and choose **Send test push**. This sends one generic push through the configured gateway. Check the browser or device notification center to verify delivery. Provider acceptance alone cannot verify display. This action skips the scheduler, does not create an inbox entry and does not mark anything read.

POST /push/test under the workspace notifications prefix accepts only the current subscription endpoint. The Worker checks the signed-in account, workspace membership and exact registered endpoint before closing the transaction and contacting the provider. No issue content is sent. The UI and Worker each enforce a one-minute cooldown. The Worker limit is per account within one isolate. Use a distributed rate limiter before a broad rollout. Scheduled pushes and tests use the same generic message.

## Workspace refresh and personal discussions

Keep TaskFlow tables out of the Postgres Changes publication for this feature. Private Broadcast uses empty JSON signals. Each receiving client refetches through the authenticated API. Membership changes take effect at the API even if a socket remains open.

After the base inbox script, install [workspace refresh](../scripts/sql/taskflow-workspace-refresh.sql) with administrator approval. At migration 0013 it adds insert, update and delete statement triggers on seven tables.

| Event | Tables | Recipients |
|---|---|---|
| project | organization_projects, organization_work_items, organization_project_editors, project_ticket_plans | Owner and current editors |
| documents | workspace_documents | Owner and members |
| rules | workspace_rules | Owner and members |
| directory | organization_members | Owner |

The base inbox triggers still signal removed members. Each statement groups affected rows by scope. Monitor recipient counts and write latency in large workspaces. After later migrations, review and reapply the workspace refresh script to include project_views, project_records, workspace_teams, team_spaces and team_managers. Public team previews and invited guests may receive refresh signals for visible team spaces and work items.

Install [personal discussion authorization](../scripts/sql/taskflow-discussion-realtime.sql) once, separately from the workspace scripts. A personal ticket uses its own private channel and 15-second polling. Realtime failures emit SQL state warnings without message bodies. The workspace inbox keeps its 30-second polling fallback. Other views may need manual refresh during outages.

To test delivery, run an updated frontend in two signed-in browser profiles with a shared test workspace. Open the same issue, change its priority in one profile and check the second profile for a private broadcast followed by an authenticated API request. Repeat with a document edit and a personal shared ticket comment. Verify an unrelated account cannot join either topic. Test revoking access and reconnecting. Use isolated test records and distinguish broadcast delivery from periodic polling.

The approved upgrade through 0023 installed 36 workspace refresh triggers across 12 tables. Team visibility updates include prior preview recipients for one refresh. Counter-only changes skip the duplicate team signal. Test guest removal and workspace-visible to private transitions with separate sessions.

## Document editor presence

Co-edit mode can show how many other editing sessions are connected to a saved document. Each tab uses a random presence key. When the editor is focused on a clean, saved revision, it can publish the revision and cursor line after a 750 ms pause. The UI shows matching line numbers only for collaborators on that same revision. Unsaved edits and blur clear the position. Document text and names stay out of presence. The document API remains responsible for saving and retrieving authorized revisions.

On a staging Supabase project with workspace Realtime installed, disable public channel access and review and apply `scripts/sql/taskflow-document-presence.sql`. Then set `VITE_DOCUMENT_PRESENCE_ENABLED=true` in the Vite build using the existing Supabase URL and publishable key. Test join, leave and workspace revocation in two separate Clerk sessions before enabling the flag on the hosted build. A room is rejoined every 60 seconds so the service rechecks membership. API refresh failures also close the room in the editor. An already-connected client may retain presence access until its channel authorization is renewed.

Presence adds one temporary room per active co-editing tab. No room is opened for view-only readers or unsaved documents. Failed connections leave document saving available. Check peak room counts and reconnect rates before wider rollout.

Co-editors can keep typing during publication. The editor retains keystrokes entered after the request started and publishes those edits against the next saved revision. It publishes after a short pause or roughly every five seconds during continuous typing, subject to request completion and conflict checks. Updates between devices remain revision-based. Text stays out of presence and broadcast messages.

### Browser reconnect fallback

When the browser reports it is online again, TaskFlow coalesces the signal for 250 ms and invalidates the signed-in account's matching workspace queries. Active reads refetch through the Worker, including when the private socket is disabled or still reconnecting. An API request already in progress can finish. Inactive queries are marked stale for their next use. Billing, provider lookups, other accounts and other workspace records are excluded. This recovery reads the latest authorized state. It has no durable offline write queue or replay cursor.
