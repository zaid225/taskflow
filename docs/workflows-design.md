# Workflow-to-tickets prototype

Open `/workflows` in the signed-in local workspace. Start from a template or create steps. Drag nodes or use the step selector, connection controls and position fields. Assign steps to a Group / Phase in Properties. Phase membership is organizational and leaves graph dependencies unchanged. Add distinct edge labels to every Decision branch. Use **Generate Ticket Drafts** to preview the valid graph in topological order. Selecting a Task shows its nearest predecessors and the tasks it may block. The longest path counts graph steps. Effort and dates come from the planner's input.

## Local drafts and task creation

**Save draft** stores one versioned draft per Clerk account in the current browser. The JSON importer validates the complete file, bounds input size, checks IDs, and rejects malformed versions before offering to replace the canvas. Export includes the graph and review edits. It omits the owner, session data, and task creation history. Browser storage can be cleared or reach quota. Export a backup before moving devices, and review existing Tasks before creating tickets from that backup.

Acyclic, connected Task steps generate tickets. Start, End, Group, Milestone, Approval and Decision steps inform planning. Branch alternatives are excluded from the default selection. A planner must select and acknowledge them before submitting. The review lists candidate predecessors and dependencies outside the batch. Graph conditions are planning annotations.

Task creation is off by default. Enable `VITE_WORKFLOW_TASK_CREATION=true` only with a confirmed isolated task backend. A confirmed batch uses the existing Clerk-authenticated POST endpoint with up to three requests in flight. It sends supported task fields and creates To Do tasks. Acceptance criteria, estimates, notes and dependency references stay in the local plan.

The browser records a reservation before sending each request. A Web Lock coordinates creation across tabs for the same account. Successful requests keep their task IDs, definitive rejections can be retried, and interrupted or ambiguous requests stay blocked for manual reconciliation. Web Locks and writable local storage are required. The current API has no server-side idempotency key, so retry protection is scoped to the current browser and cannot survive storage loss or carry over to another device.

## Proposed server persistence

Prepare a separate additive Drizzle migration after review. The current journal already contains unapplied `0002_subtasks`. The workflow migration would follow it in the journal and use new tables. It requires no changes to the existing Tasks, Profiles, or Subtasks schemas beyond relying on the owner-bound task key proposed in `0002`.

- `workflows` stores UUID, Clerk owner ID, title and timestamps, with an owner and updated-time index.
- `workflow_versions` stores a workflow and owner composite reference, an immutable revision number, bounded validated node and edge JSON, a schema version and creation time. A unique workflow and revision key permits optimistic version checks on save.
- `workflow_task_links` stores the workflow and owner, source node ID, originating revision and task ID. A unique workflow and source-node constraint supports a durable idempotency claim. Task ownership uses the composite task and owner key from `0002`. Deleting a workflow removes its revisions and links while retaining the user's tasks. A deleted task releases or tombstones its link according to an explicit retention policy to be reviewed.

Hono derives the owner from the verified Clerk session and sets the transaction-local identity before any query. Each table enables owner-scoped RLS and grants the runtime role only the operations its endpoints require. Composite owner keys enforce consistency across the reference chain. Validate size and internal graph references in Hono and test SQL constraints, owner isolation, concurrent saves, idempotency, and deletion behavior on a separate database before any migration approval.

## Proposed brief-to-workflow service

A future Hono endpoint would accept a bounded natural-language brief, verify Clerk identity, enforce per-account quotas and rate limits, and invoke a server-side provider using a secret binding. The result must satisfy a strict Zod schema with graph size limits and must pass the same deterministic graph validator before it can become an editable proposal.

Treat the brief and all model text as untrusted. Disallow tool access and arbitrary network or task writes in the generation path. Keep credentials and unrelated account data out of prompts. Display short rationales based on visible nodes, dependencies and assumptions for the user to review. Task creation remains a separate explicit action after editing and validating the proposed graph. Provider integration, cost limits and any paid calls require separate approval.

The local V5 implementation is documented in [AI Planning Studio](ai-planning.md). The server persistence proposal remains a separate review item.
