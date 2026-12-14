# Ticket projects and discussion

Open **Ticket discussion & project** in the Task Inspector. A ticket starts private. Post a comment, reply to an open thread, or copy a link to an individual comment. The owner can resolve a thread or turn a comment into a follow-up task with a backlink.

**Create project from ticket** previews the project name and the subtasks selected for promotion. Confirming creates a private project around the original ticket. Selected subtasks become owner-owned tickets with their completion state preserved, and their original subtask rows are removed in the same transaction. Unselected subtasks stay in place. The original ticket keeps its URL and conversation. Deleting the source ticket removes its project, memberships, and original discussion. Other project tickets survive as private tasks.

Under **Project access**, the owner can grant or revoke access by exact Clerk account ID. Members can find their own ID on Profile. Send the member a discussion link after granting access. Members can read project ticket titles and discussions and reply. Task mutations, follow-up creation, resolution, and membership management remain owner operations. Sharing a URL grants no access.

## Setup in an isolated environment

1. Review the target's Drizzle journal and verify the restricted runtime role and owner policy already exist. The new migration follows 0002 and relies on its composite task key and subtasks. Apply outstanding migrations only with separate approval.
2. Enable the Worker flag `COLLABORATION_ENABLED=true` and build the frontend with `VITE_COLLABORATION_ENABLED=true`. Discussion reads and mutations go through Clerk-authenticated Hono and the existing transaction-local PostgreSQL identity.
3. For optional streaming, register the matching Clerk instance with Supabase Third-Party Auth and ensure signed-in users receive the authenticated role. Review the existing Realtime policies, disable public channel access in the isolated project, and install `scripts/sql/taskflow-discussion-realtime.sql` with separate approval. The script reserves the `taskflow:ticket:` topic prefix, requires the Supabase Realtime schema and functions, and is a one-time installation.
4. Set the public project URL and publishable key in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Restart or rebuild Vite. Clerk remains the sole identity provider. Keep secret and service-role keys out of Vite. [Supabase Clerk integration](https://supabase.com/docs/guides/auth/third-party/clerk) · [Private Broadcast](https://supabase.com/docs/guides/realtime/broadcast)
5. Test with two separate Clerk sessions. Grant the second account access, post and reply in both windows, test a comment permalink through login, disconnect and reconnect, then revoke access while the second window is open. Verify its next protected fetch returns 404. Use a third account to check that the URL alone grants nothing. Verify private WebSocket delivery independently of the 15-second polling fallback.

## Access and delivery

The migration adds projects, member grants, project-ticket links and comments. The member SELECT policy expands database reads only for project tickets. The original task API retains its explicit owner predicates. Owners may resolve and reopen root threads. The database enforces same-ticket reply references and rejects replies to a reply or closed thread. Owner-scoped transaction locks serialize promotions, follow-ups, membership changes, and posting against revocation. Repeated submissions reuse their identifiers or existing mappings.

Private Broadcast carries an empty invalidation event. Hono checks access again before returning current discussion data. Every subscribe or reconnect re-fetches, and polling recovers missed events. A previously authorized reader may retain information already displayed. A cached channel authorization may briefly deliver empty notices after removal.

The first release retrieves the whole ticket thread and project ticket index. Pagination and account discovery are deferred. The integration tests use an isolated PostgreSQL engine, simulated Clerk identities, and a stand-in for the Supabase broadcast transport. They run without hosted credentials.
