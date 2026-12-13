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
