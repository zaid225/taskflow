# TaskFlow frontend

| Feature | Before frontend completion | Current implementation |
| --- | --- | --- |
| Shell, navigation, theme and authentication | Implemented | Existing responsive shell, theme and Clerk flows |
| Task list and dashboard | Demonstration data | Clerk-authenticated task list, counts and recent tasks from the Worker |
| Create, details, edit, delete and completion | Missing | Dialogs and server-backed mutations with validation and toast feedback |
| Search, status, priority and sorting | Missing | Server-side query parameters and a clear-filters action |
| Board | Static columns | Mouse, touch and keyboard-accessible moves with persistent reorder requests |
| Loading, empty and error states | Partial | Skeletons, empty states and query retries |

The task workspace uses a TanStack Query cache scoped to the current Clerk session. Requests obtain the Clerk session token and call the same-origin Hono API. Successful writes refresh the task lists, details and dashboard counts. A board move updates the cached order optimistically, restores the snapshot on failure, and uses the board returned by the Worker on success. No task data is stored in browser persistence.

`npm test` includes frontend interaction and cache tests with mocked fetch responses. Live authenticated persistence requires the PostgreSQL schema, approved runtime role and RLS setup described in [backend setup](backend.md).

The Tasks view remembers its List or Table preference. The table uses the same query and filters, and the Board link opens the existing Kanban page. Bulk deletion confirms the selected count, sends at most three concurrent authenticated requests, and keeps failed rows selected for retry. The custom account menu and photo editor use Clerk for images and the existing TaskFlow profile query for display names.

Workspace issue boards show a lightweight drag preview and update the visible status lane while the revision-checked save runs. A rejected move restores the confirmed lane and shows the server error. The personal and workspace boards finish saving before allowing a second move. Background list and statistics refreshes can continue after the board unlocks.

## V2 branch

Calendar groups the existing owned task response by due date. Month controls and arrow keys make dates selectable. The command palette is available in the signed-in header and via Cmd/Ctrl+K outside form fields. The Task table supports bulk status, priority and confirmed deletion with partial-failure feedback. Saved filters are scoped to the Clerk account in the current browser, and CSV export includes only the loaded results from the active filters.

The Dashboard derives completion percentage, priority counts, overdue tasks, upcoming tasks, and a rolling seven-day completion trend from the existing task response. The trend represents retained tasks with completion timestamps. Reopened and deleted tasks are not part of an historical event log.

Calendar, Board, Dashboard, Tasks, Profile, and the signed-in command palette load in separate client chunks. The review draft for subtasks is in [the migration plan](subtasks-migration-plan.md). Preview with `npm run dev` and the configured local Clerk origin. Review and test on staging before any production deployment.

## V3 branch

Task Details can duplicate an owned task as To Do and copy its authenticated `/tasks/:taskId` link. Shared links use the same owned-task API and preserve the destination through sign-in. Subtasks load only inside Task Details when `VITE_SUBTASKS_ENABLED=true`. The section shows actual progress and keeps the parent task status independent. Leave the flag off until the [subtasks migration](subtasks-migration-plan.md) has been approved and applied in the target environment.

## V4 workflows

The protected, lazy-loaded `/workflows` page adds a visual editor, graph validation, ticket review, and browser-local drafts. Workflows can be opened from the authenticated sidebar or command palette. See the [workflow prototype and persistence proposal](workflows-design.md) for templates, decision review, and safe task creation settings.

## V6 execution workspace

The signed-in sidebar groups Workspace, Planning and Personal destinations. Execution Center, Timeline and My Focus share owned task data and the existing Task Inspector. Workflow Studio adds an execution overlay and a read-only presentation. [Execution Center](execution-center.md) describes the derived signals, local preferences and isolated test setup.

## Route loading and performance

The public launch demo and authenticated application have separate entry chunks. Sign-in and signup share the credentials screen. The signed-in workspace loads after the session check, and recovery, verification and callback screens load on demand.

A headless Chrome comparison on the local release build used a 390 × 844 viewport and 4× CPU throttling. Sign-in loaded 594,515 decoded same-origin JavaScript bytes after the change, down from 803,652. The measured LCP values were 1,960 ms and 2,272 ms respectively. Both short captures had zero observed layout shift. These are single lab samples. Signed-in performance, INP and field percentiles require additional measurement.

## Workspace navigation

Projects, My work, Documents and Search are visible at the top of a workspace. Workspace settings expands to reveal people and teams, general settings, and owner-only workflow and billing controls. The project selector groups teams and projects using the access-scoped project response. If a saved link is unavailable, the page offers the same selector to recover. Existing shared links retain their routes. On workspace issue lists, Display controls grouping by status, priority, project or due date, with an ungrouped option. Group headers show issue counts and can collapse. Compact and comfortable density and issue-label visibility are saved per Clerk account, workspace and view on the current browser. Activity retains recent-comment order.

For the next usability check, give a new member three tasks without a tour. Find a team issue, open a shared document, then return to the workspace list. Have an owner separately find the team roster and billing settings. Record wrong turns and points where they need help.

An empty project's issue list shows a dismissible getting-started guide. The first-issue action opens the existing composer. Owners can jump straight to team management or the invitation field. Members can open the people directory. Dismissal is scoped to the Clerk account and workspace for the current browser session. The guide uses existing permissions and creates no sample data.

Open **My work → Views** to find layouts published by project owners. The directory searches accessible view and project names on the server and loads 25 views at a time without loading the workspace issue overview. Debounced search restarts from the first page. A project rename can change sort order while browsing. Links use the saved view ID so the server can check project access, return the current layout, and reject removed views. Exit a shared view to return to the default project layout. Creating and removing views still happens in each project.
