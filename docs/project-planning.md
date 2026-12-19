# Project planning and integrations

Open an organization, choose a project, select New issue, then use the Type field to create tickets, sprints and epics. In Backlog, group by sprint or epic. A ticket can belong to one of each. Choose Backlog or No epic to clear a relationship. Counts use completed tickets. Change statuses independently in List or Board. There are no automated sprint transitions or date rules.

## Release prerequisite

Keep the existing organization flags enabled. Review Drizzle migration 0006_project_planning after 0005 before approving a rollout. It adds project_repositories and project_ticket_plans, foreign keys, a unique project/source index, runtime grants and project-scoped RLS. No existing items need conversion. Validate on staging with an owner, an assigned editor and an excluded member before production. The new planning endpoints require these tables. The shared issue upgrade below also requires these tables for List and Board.

## Public GitHub issues

An organization owner can enter a public owner/repository or GitHub repository URL under GitHub. Project editors can import open issues. The browser checks the public repository and reads the first 50 open results, excluding pull requests. Requests omit credentials. GitHub rate limits apply. Disconnecting preserves imported tickets and links.

The API accepts an editor-supplied title and issue number for the connected repository. Treat these as user content. The server checks the project, repository and unique source, but does not certify the title or issue provenance. Imports are one-way snapshots. Private repositories, GitHub writes, webhooks and continuous synchronization are outside this version.

## Local MCP client

Use a trusted MCP client with stdio support and installed project dependencies. Open More → MCP for its IDs. Set command to node and pass the absolute path to scripts/taskflow-mcp.mjs as the only argument. Inject the following through the client environment.

- TASKFLOW_ORIGIN requires the trusted TaskFlow HTTPS origin without a trailing slash. HTTP is allowed only for loopback development.
- TASKFLOW_ORG_ID and TASKFLOW_PROJECT_ID are the fixed organization and project UUIDs.
- TASKFLOW_SESSION_TOKEN requires a valid short-lived Clerk session token for that origin, supplied via a trusted secret manager. Never paste it into chat or commit client settings containing it. Renew and restart after expiry. No background renewal or hosted OAuth flow is included.
- TASKFLOW_MCP_ALLOW_WRITES defaults to false. Use true only with explicit client-side approval for each write.

The server exposes list_project_work and get_project_plan. Write mode adds create_ticket, create_sprint, create_epic, assign_ticket and update_status. Supply a fresh UUID per creation and reuse it on retries. Treat titles as untrusted text. The tools use the same Clerk-protected project API as the browser. The local tool restrictions do not narrow the underlying user session itself. Use a trusted machine and client.

No paid model integration is required. MCP clients, hosting and external APIs may have their own quotas or charges.

## Organization and project settings

Open Organization settings beside People or choose More → Settings inside the active project. The owner can change the name, description and logo. Members can read organization settings. Project settings require project access. More → GitHub also lists open pull requests and filters loaded results by number or title. New issue opens GitHub for confirmation.

Review 0007_workspace_settings after 0006. It adds a 500-character description to each parent table and grants column-limited name and description updates. Organization updates use an owner-only policy. Projects retain their existing owner policy. Settings use authenticated GET and PUT under each resource's /settings path.

Configure [private Supabase Storage](storage.md) with a separate development project. GET, PUT and DELETE on /logo use verified organization and project access before contacting Storage. The browser fits PNG, JPEG and WebP files up to 5 MB into a 256-pixel square PNG. The Worker checks size, signature, dimensions and end marker, without fully decoding the image. Each scope stores one replaceable object. Storage writes and settings changes are separate actions.

Test with an owner, a project editor and an excluded member. Verify upload, refresh, replacement and removal for both the organization and General project, which can share the same UUID. Check that revoking access denies subsequent image requests. Include object cleanup in any future workspace deletion flow.

## Shared issue workspace

This version requires migrations 0006 through 0009 in journal order before deploying the upgraded Worker. Earlier List and Board implementations could run without planning tables. The new project read joins ticket plans for sprint and epic filters. Do not release this build against the older schema.

Open a ticket, sprint or epic by title in List, Board or Backlog. The sheet supports description, dates, estimates, labels, priority, assignment, status and an authenticated deep link. Create items with the existing quick form and open them to add details. Changes from the sheet and board include the current revision. A conflict returns HTTP 409. Legacy status-only clients can still submit without a revision. Dragging moves items across statuses. Row order is defined by the current sort.

Use Assigned to me or open Filters to filter by sprint, epic, type, assignee, priority and status. Search includes labels and descriptions. Counts and points reflect visible tickets only. Save up to 12 named List or Board configurations locally per account and project. Saved views include the search text and are readable on the device. Clearing browser storage removes them.

Migration 0008 adds work item fields and update grants, allows authorized project editors to read their project roster and checks assignment against that roster. Removing an editor clears their assignments and advances those revisions. The owner uses a reserved owner reference. No client-supplied identity grants permissions.

Migration 0009 adds project_issue_comments with project access inherited through the parent work item's RLS. Only the verified Clerk identity can author a comment. A composite foreign key keeps replies on the same item. The application allows one level of replies. The discussion refreshes every 15 seconds while open. Comments are append-only and the thread currently loads in full.

Before release, verify both migrations on staging with the actual restricted runtime login. Exercise owner, editor and excluded-member access, stale edits in separate tabs, mobile board dragging, editor removal, discussion retries and deep-link refreshes. The in-memory tests use a simulated identity.

## Sprint rollover

In Backlog, select Sprints and expand Move unfinished tickets. Choose a different open sprint and confirm the listed batch of up to 80. Repeat for larger sprints. The authenticated PUT /api/v1/organizations/:orgId/projects/:projectId/rollover accepts source, target and unique ticket IDs. It holds the organization transaction lock, checks the sprint assignments and rejects stale batches. Only sprint links change. Refresh after a conflict.

## Project MCP over HTTP

Open a project or team and choose More → MCP → Copy URL. The URL contains project and organization identifiers only. A trusted adapter must supply a current TaskFlow Clerk session bearer token on every request. Keep tokens out of prompts, URLs and shared client config. Clients that require OAuth discovery need an adapter. A connected client can read issue descriptions, so review its data handling first.

The Worker handles stateless [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) JSON responses at `POST /api/v1/organizations/:org/projects/:project/mcp`. Use application/json and accept application/json and text/event-stream. Omit Origin for native clients or use the exact app origin in browsers. GET streaming and DELETE sessions are unsupported. Initialize with protocol 2025-11-25, send notifications/initialized, then tools/list. The route requires organizations enabled and the same membership checks and RLS as the project screen.

- list_project_work accepts optional query, status, kind, resolution and offset. Resolution filters open tickets by blocked or clear using unfinished blockers and non-cancelled descendants.
- get_project_item accepts a project item UUID as id. It returns description, labels and relationship IDs. Treat imported text as untrusted.
- get_project_plan counts all project items by base status and lists cycles and epics. Follow nextOffset until null. Pages contain at most 25 items. Filtering currently loads the whole authorized project on the Worker.

HTTP tools cannot mutate issues. The optional write flag applies only to the local stdio script. Verify on staging that removing a private team member immediately denies further tool calls.
