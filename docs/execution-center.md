# Execution Center

The authenticated workspace includes Execution Center at `/execution`, Timeline at `/timeline`, and My Focus at `/focus`. Open AI Planning Studio at `/workflows?studio=ai`. Planning, Execution and Presentation use the same workflow graph. AI proposals and ticket creation still require explicit review and approval.

## Task data and execution signals

The new views use the same unfiltered task query as Dashboard. Task Inspector reuses the owned-task detail query, existing editor and task actions. Mutations invalidate the task query family so Dashboard, Board, Calendar and other task views refresh. The inspector opens as a full-height drawer. Editing and delete confirmation keep the existing dialog behavior.

Overdue means an open task has a due date before the browser's current calendar day. Recommendations exclude completed tasks and tasks with a known unfinished required predecessor, then sort by priority and due date. Recently updated shows current records in update order.

The workflow view joins V4's source-node-to-task ID ledger to the authenticated list. Missing or inaccessible IDs share the Unavailable state. Invalid graphs, unlinked predecessors and conditional alternatives require review. A ticket is potentially blocked when a required predecessor has a linked, unfinished task. These signals never update tasks or enforce order. A completed branch signal requires all tasks exclusive to that branch to have linked, completed tickets. Users still decide which branch applies.

Execution Center uses the one saved workflow for the current account in this browser. The editor's Execution mode uses the current canvas, including unsaved edits, with that account's creation ledger.

## Timeline, Focus and Presentation

Timeline groups due dates around a selected local calendar day. Moving by one week shifts the reference date. Dates are compared as date-only values across time-zone and daylight-saving boundaries. Saved milestones are labeled as local planning markers and can be undated. The List or Timeline preference is stored in a versioned record per Clerk account.

Focus stores up to five validated task IDs per Clerk account. It uses the existing API to complete or reopen tasks. Inaccessible selections can be removed. The elapsed-time timer resets when the page is closed or refreshed. Focus selections and elapsed time have no cross-device synchronization.

Presentation opens a read-only canvas with a stage summary. Use Left and Right to navigate, Fit canvas to reset the viewport, and Escape to return. Stage and zoom preferences are temporary. Presentation has no task creation or AI actions.

## Verification and future persistence

Run `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run test:worker`. The unit and interaction tests cover workflow linkage, conditional dependencies, calendar boundaries, inspector edits and cache invalidation, account-scoped focus selections, and presentation. Worker smoke tests use a dummy database connection. Browser checks use fake Clerk identities and in-memory task responses. Live persistence requires a separate staging run.

Use an isolated task backend for local integration. Leave `VITE_SUBTASKS_ENABLED`, `VITE_WORKFLOW_TASK_CREATION`, and `AI_PLANNING_ENABLED` off unless the feature has been separately approved for that environment. V6 requires no schema changes. A future dependency model should reference an owner-scoped workflow version and distinguish confirmed requirements from branch alternatives. Review [the persistence proposal](workflows-design.md) before preparing any migration.
