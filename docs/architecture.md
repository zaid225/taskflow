# TaskFlow architecture

Vite serves a React application with one declarative BrowserRouter. The Clerk provider lives inside that router. Public design-system and not-found pages can render without Clerk configuration. An auth boundary handles provider loading and failures, and a session guard protects the dashboard, task list, and board.

Custom forms and verification screens live under `src/features/auth`. Clerk owns authentication attempts and sessions. Google OAuth returns unfinished attempts to the app’s `/sso-callback`, which uses Clerk’s callback handler and routes to custom signup or verification screens as needed. The task views use the Worker API with a TanStack Query cache scoped to the active Clerk session.

The Hono Worker independently verifies Clerk bearer sessions. Each task operation binds the verified Clerk user ID in a transaction-local PostgreSQL setting and passes that transaction into the owner-scoped repository. Worker-first routing serves the API under `/api`, while static assets use SPA fallback. Route handlers validate shared Zod schemas, services serialize task records, and the Drizzle repository owns PostgreSQL queries and transactions. The React guard only controls the frontend experience.

The optional [ticket collaboration feature](ticket-discussions.md) adds project membership and private per-ticket notifications. Task data continues to flow through the authenticated Worker.

## Workspace synchronization

TaskFlow uses a single write path through Hono and PostgreSQL. The Worker verifies Clerk membership and applies transaction-scoped identity and RLS. Private Supabase Broadcast sends refresh hints. After a socket reconnect or a browser online event, the client reconciles workspace reads through Hono. The browser online path also works when Realtime is disabled. TanStack Query invalidates matching data for the current account and workspace and immediately refetches active queries. The read fallback excludes billing and provider calls. [Realtime setup and limits](workspace-realtime.md)

| Role in the distributed design | TaskFlow today | Next reliability step |
|---|---|---|
| Local client state | Session-scoped query cache and opt-in IndexedDB storage for unsent document drafts | Add a durable mutation queue only where the domain supports idempotency and conflict review. Keep paid actions, permission changes and deletes online |
| API and live delivery | Hono REST and private Supabase WebSockets | Add a resumable sync endpoint when customers need durable offline access. Keep access checks on every replay page |
| Authoritative state | PostgreSQL over Hyperdrive, with RLS | Add a bounded change log with a per-workspace commit-ordered cursor if reconnect snapshots become too costly |
| Search | PostgreSQL queries through the authorized Worker | Measure broad searches and add PostgreSQL indexes where query plans show benefit. Evaluate an external index after that, with current access checks before returning results |
| Async side effects | PostgreSQL-backed notification jobs and scheduled push, with separate GitHub integration | Add a transactional outbox for durable provider and indexing jobs, then route to a managed queue when dispatch lag or independent scaling warrants it |

### Device drafts

On the Documents page, **Save on this device** stores one draft per Clerk user and workspace in IndexedDB. The title may be unfinished. This is a manual checkpoint and makes no publish request. A workspace connection failure keeps the open editor available for device saves. Returning after reload requires a successful workspace read, and restoring an existing document requires a fresh read of that document. Revision mismatches enter the existing conflict review. Publishing remains a separate action. A successful publish removes the exact matching checkpoint. Restoring also reads the draft ID when its first save may have succeeded without returning a response. If the server already contains the same text, TaskFlow opens that saved document and clears the matching local copy without sending a second write.

Drafts expire after seven days and are removed on a subsequent storage read for that workspace. The copy can survive browser restart and sign-out. Use **Remove local draft** before handing a shared browser to someone else. The account and workspace keys isolate drafts within TaskFlow, and browser storage remains accessible to code running on the same origin. There is no offline workspace browser or background publish queue.

### Durable sync proposal

Start with online collaboration and read recovery. Introduce offline drafts before a generic mutation queue. A queued mutation would carry a client-generated operation ID and the entity revision it was based on. The server would validate the caller and current membership, then record the mutation receipt and data change in one transaction. A duplicate would return the earlier outcome. Stale revisions would require review. Revocation would deny queued writes and force a refresh of accessible data. Previously downloaded information on a disconnected device cannot be recalled remotely.

A change cursor must follow commit visibility. An ordinary sequence can allocate values to transactions that commit in reverse order. A per-workspace counter updated under a transaction lock is one possible starting point, subject to measuring contention in hot workspaces. Return bounded, access-filtered pages and advance past scanned entries even if the user cannot see them. An expired cursor requires a fresh authorized snapshot. Treat deletion and membership changes as sync records so connected clients can discard stale state.

For external effects, write outbox jobs in the same PostgreSQL transaction as the triggering change. Separate workers can claim bounded batches and retry with backoff. Every consumer needs idempotency and failure inspection. Recheck tenant access before copying private data to an index or an integration. Supabase Broadcast can continue providing immediate hints while the durable path catches up.

### Capacity and rollout

Planning example, with no load-test evidence yet. At one million daily active users and 30 reads and five writes each per day, averages are roughly 347 reads and 58 writes per second. A fivefold peak gives roughly 1,736 reads and 289 writes per second, before reconnects, retries or fan-out. At 300 bytes per durable change event, five million writes per day would produce about 45 GB of raw events in 30 days, excluding indexes, replicas and backups. A large workspace can be hot even if aggregate load is modest.

Set initial staging targets of p95 under 500 ms for authorized reads and p95 under two seconds for foreground refresh under normal connectivity. Test reconnect bursts and private-team revocation with distinct Clerk sessions. Track DB connection pressure, access-check latency, API error rate, fan-out, and recovery time. Scale PostgreSQL and optimize query plans first. Keep current-authorization and read-after-write requests on authoritative reads. Add read replicas for measured lag-tolerant workloads.

Design checklist score is 6/10, with five of eight items addressed in this design. Requirements, estimates, database scaling, cache strategy and staged rollout are documented. Three gaps remain.

- **Redundancy.** Rehearse PostgreSQL backup restoration and regional failure recovery, then record recovery objectives and measured recovery time.
- **Async queues.** Validate the outbox and replay behavior in staging before using it for critical provider operations.
- **Monitoring.** Establish production baselines and alert thresholds for reconnect rate, refresh latency, PostgreSQL saturation and oldest pending job.

Roll out to an isolated staging workspace, verify authorization and recovery, then enable the client change for a limited cohort before broader release. Rollback can restore the previous client while retaining API contracts.
