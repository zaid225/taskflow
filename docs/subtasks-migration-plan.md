# Subtasks migration review

The generated [0002 Drizzle migration](../drizzle/0002_subtasks.sql) is ready for review. It has not been executed. The existing migrations remain unchanged.

- The supporting unique index on `public.tasks(id, user_id)` precedes creation of the composite foreign key `subtasks(task_id, user_id)`. The constraint enforces a shared owner and cascades when the parent task is deleted.
- The migration creates the new table with a UUID key, a title length check, optional completion timestamp, creation timestamp, and an index for parent-scoped reads and cascade lookups. No existing rows require a backfill.
- RLS checks the transaction-local Clerk identity in both `USING` and `WITH CHECK`. The policy targets `taskflow_runtime` once that role exists. A fresh database gets the runtime policy and grants when the [role setup](../scripts/sql/taskflow-runtime.sql) runs.
- Revocations affect only `public.subtasks`. They remove Supabase default table grants from `PUBLIC`, `anon`, `authenticated`, and `service_role`. The runtime role receives SELECT, DELETE, INSERT on parent ID, owner ID and title, and UPDATE on title and completion only. Existing table policies and role memberships are unaffected.

The parent index build and foreign key can take locks on `tasks`. Measure staging execution time before choosing a production window. A concurrent index build would require a separate plan outside a normal transactional Drizzle migration.

After explicit approval, test the migration first on an isolated staging database. Verify parent cascade, invalid owner references, unset identity, missing and foreign parents, cross-user child IDs, and effective privileges with the restricted runtime role. Enable the frontend only after those checks pass.
