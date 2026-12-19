# Private teams and issue intake

## Access model

Owners open the workspace member directory and choose **New team**. With team spaces enabled, the default is private. Set a permanent prefix such as ENG or choose a roster for grouping members without creating an issue space. Search for existing workspace members and assign roles. Opening preview access to the whole workspace requires confirmation.

| Role | Preview | Edit issues | Configure team workflow | Manage membership |
|---|---|---|---|---|
| Workspace owner | Yes | Yes | Yes | Yes |
| Workflow manager | Yes | Yes | Yes | No |
| Editor | Yes | Yes | No | No |
| Guest | Title, number and status | No | No | No |
| Other workspace member | Only on workspace-visible teams | No | No | No |

Separate project grants remain independent. External guests must join the workspace first. The team selector offers Issues, Backlog, Cycles and Triage. Incoming, snoozed and accepted counts cover open unassigned issues before display filters. Snooze expiry is checked every 15 seconds while triage is mounted. Reorder custom statuses within their base stage under team settings. The base stage determines reporting.

## Data path and revocation

Clerk session → Hono organization routes → project service → Drizzle transaction with local Clerk identity → PostgreSQL RLS. The owner submits a versioned roster. The service checks active workspace membership, manager eligibility and non-overlapping guest roles. Roster changes synchronize project editors in the same transaction. Access checks run on each API request.

Supabase private Broadcast sends empty signals to per-account channels. On a visibility change, former viewers also receive a final refresh. Future private work changes exclude them. Updating the team sequence alone skips the extra team signal. The client invalidates user and workspace scoped query keys. Project and guest preview polling backs up missed messages. Revocation cannot erase previously downloaded information. Verify reconnect behavior and cached screens on shared devices.

## Capacity and rollout

Planning assumptions for a first pilot are 1,000 daily users and 50 writes each, about 0.58 writes per second on average or 5.8 at a tenfold peak. At 20 recipients per write that implies roughly 116 signals per second before multiple statements or client refetches. A 1 KiB audit row per write would consume about 49 MiB per day before indexes and extra trigger events. Measure actual fan-out and retention before increasing limits. Target p95 API reads below 500 ms and monthly availability of 99.9%. These are goals, not measured results.

Keep authorization reads on the primary. Inspect query plans and connection pool saturation before increasing database capacity. Consider replicas for historical reporting only. Keep tenant scope on every key. Avoid caching private access decisions across requests.

Design diagnostic score is 8/10 with six of eight criteria covered in the design. Two gaps remain.

- Redundancy needs a verified database failover and restore drill with measured recovery time.
- Asynchronous delivery needs a durable outbox and bounded retry queue if synchronous fan-out causes write latency. Recheck recipients at delivery and deduplicate events.

Before rollout, instrument API p95, 5xx rate, SQL warnings, refresh lag and authorization failures without recording content. Alert on p95 above 500 ms or errors above 1% for five minutes. Stop rollout immediately on unauthorized access.

Use the [activation guide](integration-activation.md). On staging exercise owner, manager, editor, guest and outsider sessions. Check search, direct URLs, exports, notifications, team links and MCP after each downgrade. Test custom status ordering and triage with a second browser. Canary the matching Worker and UI together. Keep roster enforcement active after adoption. Pause mutations and revert to a compatible build on failure. Preserve the database history.

## Automatic cross-team issue routing

A workspace owner opens a source team’s Settings and chooses **Route new issues**. Add up to eight ordered rules matching a title substring or an exact label, ignoring case. The first matching destination the author can edit wins. With no eligible match the issue stays in its source team. The composer shows the destination before submission. An access or rule change that alters the destination requires a fresh preview. The destination allocates the issue number and applies its own priority rules in the same transaction. GitHub imports, schedules and existing issues retain their original team.

## Million-account capacity target

One million registered accounts with 10% active daily, 100 reads and 10 writes per active user per day implies about 116 reads/s and 12 writes/s on average. A tenfold peak implies about 1,160 reads/s and 116 writes/s before background traffic. For one million *daily active* users multiply these figures by ten. At 20,000 concurrently open project panels, the existing 15-second polling interval alone adds about 1,333 requests/s. These are workload assumptions.

The routing permission query looks up at most eight destination IDs under RLS. Duplicate-create checks fetch one issue by primary key. Overall capacity still depends on project reads returning full lists, refresh fan-out and the transaction lock shared by one organization's writers. Before rollout, load-test both many small workspaces and one busy workspace on isolated staging. Measure p95/p99, lock waits, connections, rows per response and timeout rate. Prioritize cursor pagination and bounded reconnect refreshes, then narrow lock scope only after concurrent membership-revocation and issue-number tests. Compare measurements to the pilot targets above. Verify backup restore and failover and introduce a monitored outbox for asynchronous deliveries before claiming million-user capacity.

Project detail and planning queries refresh on matching Broadcast events. With a subscribed channel for the active user and workspace, they also poll every 60 seconds to recover from missed signals. On disconnect or a different workspace scope they poll every 15 seconds. For 20,000 continuously visible detail panels, the scheduled polling component is about 333 requests/s while subscribed. This estimate excludes invalidations, retries and planning queries.

Choose **More → Browse issues by page** to open a bounded project read. The view fetches 50 ticket summaries at a time and opens the existing issue editor on selection. Each page rechecks project access. The API sorts by immutable UUID and returns an exclusive next cursor. Concurrent inserts before the cursor appear when browsing again from the first page. Board, hierarchy and filtered lists still use the full project response.


The paginated issue browser applies title, team key, status and priority filters before taking a page. Title searches match literal substrings and lookups by team key match the full key. The response is limited to 50 summaries by default and 100 at most. This bounds response size, while title scans can still grow with project size. Evaluate query plans and latency using large synthetic projects before adding a search index. Private results use the existing user- and workspace-scoped client cache and database authorization. Board and hierarchy still fetch the full project to resolve relationships.
