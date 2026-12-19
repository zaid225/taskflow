# Workspace tools

This local build requires the [project planning](project-planning.md) migrations 0006–0009, [annual billing](annual-billing.md) migration 0010 and 0011_workspace_tools in journal order. Do not deploy against a database at 0005. Database execution and deployment require separate approvals.

## Documents

Select Documents in an organization. Search by title or start a note. Every active organization member can read and edit every note, even without access to a particular project. Keep private project information out of these notes. Each save requires a title of 2–120 characters and accepts up to 8,000 characters of plain text. Save before navigating away. The editor is optimistic about concurrent access. A revision conflict preserves local text so you can copy it and reload. There is no live co-editing or version archive.

## Rules

An owner can rename the three lanes for the project list, board and issue editor, organize suggested labels into groups and enable one case-insensitive title rule. A matching ticket takes the configured priority on creation or GitHub import in the same database transaction. Retries skip existing records. Turning the rule off leaves existing tickets unchanged. These names preserve underlying status semantics. Other views may show the original status names. Removing a label suggestion leaves existing issue text intact.

## API and migration review

All paths below are relative to `/api/v1/organizations/:org`. The Worker verifies Clerk identity and uses the restricted transaction before accessing records.

- GET /documents returns summaries. GET /documents/:doc returns one note. PUT /documents creates at revision 0 or compares the submitted revision before updating. The workspace_documents table has a recent-document index and restricted insert and update columns.
- GET /rules returns defaults or the shared configuration. PUT /rules is owner-only and checks revision under the organization lock. The workspace_rules table contains one validated JSON configuration per organization.
- POST /inbox/read accepts up to 50 comment IDs from the caller's current inbox. GET /inbox returns read flags. The inbox_receipts table has a unique comment and reader index. RLS requires current project visibility and a matching transaction identity. Browser read markers remain a fallback. Sync read status retries unsynced markers.

Migration 0011 adds three RLS tables and their indexes, foreign keys and policies. The runtime role has no delete grant. Removing a parent cascades to its dependent records. No existing task or profile data needs conversion.

## Staging checklist

1. Test with isolated owner, member and unrelated sessions. Confirm an outsider cannot open a copied document ID. Save concurrent edits from two tabs and verify conflict recovery.
2. Rename lanes, add labels and enable the rule. Check matching and unrelated titles, duplicate creation retries, manual priority edits, GitHub imports and drag between lanes.
3. Read a discussion on one device. Refresh another device and check the same account and a different recipient. Revoke editor access and confirm the project disappears.
4. Verify the private [Supabase bucket](storage.md) and Razorpay sandbox separately. No cloud scheduler, GitHub App write access or payment webhook consumer is included.

## Issue presets and local access

Run `node scripts/check-local.mjs` to check root `.dev.vars` and the Vite configuration without contacting providers or displaying credentials. Restart `npm run dev` after edits. The dev script defaults to showing organizations. Use `VITE_ORGANIZATIONS_ENABLED=false npm run dev` to opt out. The Worker also requires ORGANIZATIONS_ENABLED enabled, as configured in Wrangler. Billing is optional.

In Workflow rules, owners can preview Standard, Engineering, Design or Support lane names and choose a color for each lane. Save to apply across the project board, grouped lists and workspace issue overview. The existing rules JSON stores optional colors. Older builds with a strict schema cannot read rules containing colors. Before rolling back, deploy a compatible reader or remove the optional colors through the current rules API.

Select a suggested label in issue properties to toggle it. Custom suggestions override built-ins by name. The eight-label limit still applies. Labels such as Blocked describe the work and do not change its status. Project filters support exact case-insensitive label matching in saved views and shared links.

### Label directory and picker

Open Labels in the organization sidebar. Search by name, description or group, narrow to a group, or sort by issue count. Counts cover accessible tickets, including completed tickets. Select a row to open the filtered issues. Owners can open Manage labels, customize a built-in suggestion or add a label, choose its group and color, then save rules. Names are stored on issues as text. Renaming a suggestion does not migrate those strings.

Expand Labels during creation or use the picker in issue properties. Enter selects an exact match or adds a one-off label. Click a label in a project list or board to filter. The Worker applies initial labels in the same authenticated transaction as creation. Deploy the updated reader and writer together before using the optional description and color fields. Older strict rules readers reject these fields.

## Project issue workflows

Use Display to hide columns for this account and project in the current browser. Turn off Group by status to see nested tickets. A child stays visible when its parent is filtered out. The grouped list and board retain the parent reference.

Migration 0012 adds stage, parent_id and blockers to organization_work_items plus a private issue_subscriptions table. Review and apply it separately before setting ISSUE_WORKFLOW_ENABLED=true on the Worker. Keep the flag enabled once people use the new stages. A legacy reader will see Backlog and Cancelled as To Do and In Review as In Progress. Personal tasks retain their existing states.

The service checks same-project relationships under an organization transaction lock. Parents depend on children for cycle detection. Blockers are advisory, with up to 24 per ticket. Parent and blocker references are validated by the service, so future deletion paths must clean up both. Check nested links, circular references, stale edits and cancelled sprint rollover in staging.

Mention someone using the comment picker. Follow an issue in its editor and use Mentions or Following in Inbox. These filters cover the latest 50 accessible comments from others. Read receipts sync, snoozes stay local, and no external messages are sent.

## Private integrations

Configure these independently on the Worker. Keep credentials out of Vite and Git.

- Create a private Supabase bucket named taskflow-issue-images with no public read policies. Use the existing Supabase S3 settings and enable ISSUE_IMAGES_ENABLED=true only after testing private access. Issue descriptions support headings, bold, italics, inline code and PNG references in Preview. Upload accepts PNG files up to 1 MiB and 2048 pixels per side with basic header checks. Upload happens immediately. Discarding edits or removing a reference can leave an unused object. Plan a retention and cleanup process before broad rollout.
- Bind GITHUB_REVIEW_PROJECT to one trusted project UUID and GITHUB_REVIEW_REPOSITORY to owner/repo. Store GITHUB_REVIEW_TOKEN as a Worker secret with read access to pull requests for only that repository. All authorized project users can read this metadata regardless of their individual GitHub access. Confirm the audience before enabling. The GitHub tab refreshes every minute while active or on demand. Use Previous and Next to browse pages of 50 open pulls or 100 [reviews](https://docs.github.com/en/rest/pulls/reviews#list-reviews-for-a-pull-request) per selected pull. There is no write-back, webhook processing or inline review thread sync.

In staging, test access as an editor and again after removing that editor. Verify anonymous requests fail and other projects cannot retrieve the image or GitHub data.
