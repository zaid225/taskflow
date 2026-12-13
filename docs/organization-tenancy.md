# TaskFlow-owned organizations and private projects

**Design review complete · Ready for local implementation.**

TaskFlow owns the organization lifecycle, invitations, directory, roles, project grants and workspace switcher. The existing custom authentication flow supplies a verified person ID. Organization authorization has no dependency on Clerk Organizations, organization claims, invitation APIs, membership webhooks or hosted management screens.

## What a member experiences

Personal remains the first workspace for existing accounts. In the custom switcher, **Create organization** asks for a name and previews the resulting workspace. Creating it inserts the organization and its first owner in one transaction. The new workspace opens empty. Creating a private project gives its creator the manager role. A ticket can become the first ticket of a project while retaining its URL and discussion. A project has its own ID and survives deletion of its founding ticket.

**People** has Members and Pending invitations. An invitation specifies a recipient and optionally an initial private project and role. The preview lists exactly what accepting grants. The recipient signs in, sees the organization, inviter and proposed access, then explicitly accepts. A member without project grants sees the workspace home and an empty project list. Unauthorized project names, counts and search suggestions stay hidden.

The switcher shows only workspaces the current person can enter. Give each tab its own workspace URL. Opening a deep link resolves membership on the server before displaying names or content. Browser Back, two tabs and a pending autosave must all keep the correct workspace. A last-used preference is only a navigation hint.

## Division of authority

| Role | Authority |
| --- | --- |
| Organization owner | Manage admins, transfer ownership, archive organization and administer membership |
| Organization admin | Invite and remove ordinary members, revoke invitations and manage the roster |
| Organization member | Enter the workspace and its explicitly granted projects |
| Project manager | Manage that project's roles, tickets and archive state |
| Project editor | Create, edit, complete and reorder tickets, post comments and replies |
| Project commenter | Read project work, comment and reply |
| Project viewer | Read project work and discussions |

For the first release owners and admins can create projects. Ordinary members can become project managers by grant. Organization administration alone does not expose private project content. Only an existing project manager can grant project access. A combined organization-and-project invitation checks both permissions at issue and acceptance. Organization owners alone can grant administrative roles, through a separate audited action. Assignment, authorship and a copied link grant no access.

Require at least one active organization owner. Each active project needs a manager to accept writes. A project that loses its last manager through emergency removal enters a frozen recovery state in the same transaction. For a routine departure, preview the projects needing a successor and complete those transfers first. For a managerless frozen project, existing readers retain read access; the recovery transaction appoints an active manager and unfreezes writes together. Allow an owner to appoint a replacement through an explicit recorded recovery action without first reading private tickets. This is a privileged recovery path and should notify affected members.

## Data and API

Use TaskFlow-generated UUIDs for organizations and projects. Keep the verified string user ID for actors. A human-readable slug can change without changing authority or breaking an ID-based link.

| Record | Important invariants |
| --- | --- |
| Organizations | Stable ID, display name, lifecycle state, creator and timestamps |
| Organization memberships | Unique active organization/person pair, role and membership instance ID. Rejoining creates a new instance |
| Invitations | Organization, intended verified email, inviter membership, token digest, expiry, terminal state, optional project grant |
| Projects | Independent project ID and organization ID. Creating ticket is an optional reference |
| Project memberships | Composite references ensure project and organization membership belong to the same organization |
| Tickets, comments and attachments if later added | Consistent organization/project ancestry enforced by composite keys. Author and assignee are distinct from ownership |
| Membership events | Restricted append-only records of actor, action, target, time and scope. Exclude tokens and comment bodies |

Expose organization creation and listing at `/api/v1/organizations`, members and invitations under the organization, and tasks under `/organizations/:orgId/projects/:projectId/tasks` within the same API version. Accept invitations at a separate authenticated endpoint. A request body may identify a proposed recipient but cannot identify the acting user. Return 404 for inaccessible resources and 403 for disallowed operations on visible resources.

Every organization request verifies the bearer session, looks up active database membership, then checks the operation-specific project role. Set the verified actor and requested organization transaction-locally for RLS. The requested organization ID alone proves nothing. Apply identical visibility to list, detail, aggregate, export and search queries. Include organization and project in reorder locks and reject mixed-scope bulk actions atomically. Coordinate access-changing transactions with writes so a removed member cannot complete a new write using a stale authorization decision.

Existing owner-only task policies and endpoints must explicitly select personal records before enabling organization rows. PostgreSQL combines permissive policies with OR. A legacy creator policy could otherwise preserve access after removal. Test policies as the actual restricted role, including missing transaction context. [PostgreSQL row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) · [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

## Invitation and removal lifecycle

Generate cryptographically random single-use tokens and retain only their digests for redemption. Use a short expiration, rotate on resend, and enforce per-actor, organization and recipient limits. At acceptance, use the authenticated subject to retrieve its currently verified email addresses through the server-side identity adapter. The existing middleware supplies only a user ID. If verification is unavailable, return a retryable error and leave the invitation pending. Trim surrounding whitespace, normalize the domain to its lowercase ASCII representation, and compare the local part exactly, preserving case, plus tags and dots. On a mismatch, allow switching accounts or requesting a corrected invitation without disclosing the intended address to the wrong account. An email typed into a form is insufficient. Start with a manually shared private invitation link to avoid requiring an email delivery service. Keep tokens out of logs, analytics, referrers and authentication return URLs. A dedicated landing page can consume a fragment into a short-lived server-side handoff before sign-in. GET requests and link previews must never accept invitations.

In one transaction, lock the invitation, verify its state and recipient, recheck the inviter's current authority, then create membership and the approved project grant. A concurrent retry by the same recipient returns the established outcome only while that membership instance is still active. Replaying an accepted invitation after removal cannot recreate membership. For an existing member, accepting an invitation preserves their organization role. Project role changes for an existing grant use the explicit role-management action. A different user, revoked invitation or removed inviter gains nothing. An archived organization rejects new grants. Removing a member invalidates project grants attached to that membership instance, cancels their outstanding invitations and records the event. Rejoining starts with fresh access. Removal also revokes pending invitations addressed to the departing account’s verified addresses. An in-flight acceptance must recheck under the same organization lock so an older invitation cannot silently restore access.

## Administrative boundaries

The People directory shows active members only to other active members of the same organization. Limit ordinary directory results to the display name, avatar and organization role. Pending addresses and invitation controls belong to authorized administrators. Use a dedicated directory projection so a project invitation never grants access to another person's private profile or email. Paginate member, invitation and audit lists with a bounded page size.

Creation is the sole bootstrap path. An authenticated person may create an organization and receive the first owner membership in one constrained transaction. Listing a person's workspaces reads only their own active memberships and needs no preselected organization. Use a caller-scoped idempotency key for creation so retrying after a lost response returns the original workspace. Regular member endpoints cannot bootstrap ownership. Server-side input schemas reject actor IDs, ownership overrides and unsupported roles.

An organization owner may archive with explicit confirmation. Archive closes pending invitations, freezes content writes and disables new channel admissions. Owners retain a separate management route to inspect the archive and restore it. Restoration keeps revoked members and expired invitations inactive. For emergency suspension, disable the membership in TaskFlow and check its state on every protected access, including requests with an unexpired identity token. Preserve historical authorship. For sole-owner account loss, first use the existing identity-provider recovery flow. If that fails, freeze privileged changes and require two independent operators to approve a transfer against previously established organization ownership evidence. Record the case, evidence references, approvers and recipient membership, then notify existing owners. Until an operator procedure and evidence source exist, leave ownership unchanged.

Record grant changes, invitation acceptance, removal, recovery and archive decisions in the same transaction as the change. Include previous and resulting roles and a request identifier. Restrict audit reads by scope and prevent the runtime role from updating or deleting events. Re-read the actor's current role under lock before privileged writes. Require a recent verified session for ownership transfer or recovery.

## Switching and realtime

Namespace query keys, local planning drafts and focus selections by user and workspace. Keep old personal drafts personal. Cancel previous reads and subscriptions on switching. Bind mutations to the workspace in which they began, including retries. Exports, dashboard counts and command-palette results must obey the same visibility rules as ticket reads.

Private Realtime topics include organization, project and ticket. At subscription time, check the verified subject against TaskFlow membership and ticket ancestry in PostgreSQL. Broadcast an empty change signal, then authorize the content fetch through Hono. On an access-denied response, close the channel, evict the affected project queries and dismiss open ticket or export previews. Late responses from a former membership must be discarded. Rejoining creates a new cache scope. Revoke access in PostgreSQL immediately; a cached channel may briefly receive empty notices and previously displayed information cannot be recalled.

## Compatibility with the current repository

- The current schema ties project identity to the source ticket with a cascading foreign key. Make the project the parent of its ticket links. Store founding-ticket provenance as an optional reference that clears on ticket deletion. Create the project, founding-ticket link and first manager grant in one transaction; a repeated conversion of the same ticket returns the existing authorized project. Deleting a ticket cascades to its own discussion and association rows only. Test deleting a founding ticket, including its comments, while retaining the project, roster and sibling tickets.
- The current comment follow-up link references only a task ID. Constrain follow-ups to the same organization and project, including direct database writes. Keep membership management for personal shares scoped to personal tickets. Organization project grants must use the organization membership instance.
- The legacy private channel helper accepts a task creator or a ticket-project member on a ticket-only topic. Restrict that helper and its emitters to personal scope before enabling organization tickets. Exercise both old and new topic formats with a removed creator. Update the discussion query key, subscriptions and mutation invalidation together.
- Keep organization content out of device-local workflow history, presentation exports and external AI requests in the first release. Enable each surface only after it can enforce project access, scope storage to the membership instance, and explicitly authorize export or provider transfer.
- The current engineering instructions specify owner-scoped task queries. Before implementing shared organization task writes, align that contract explicitly: personal routes keep the verified-owner predicate; organization routes require verified actor, active membership and operation-specific project authority. The restricted database role must have no direct membership-escalation path.

## Authorization decisions for the first release

| Operation | Required authority and outcome |
| --- | --- |
| Delete an organization ticket | A project manager confirms deletion. Creation, assignment and organization administration confer no deletion privilege. |
| Resolve or reopen a discussion | An editor or manager can moderate a root thread. A commenter can post and reply to open threads. Creating a follow-up ticket requires editor or manager access to that same project. |
| Remove an organization admin | An owner performs the change. An admin may remove ordinary members only. A request to demote or remove the final owner returns a conflict and leaves the roster intact. |
| Open an archived organization | Ordinary content routes, exports and subscriptions deny access. An owner may inspect archive metadata and restore through the management route. Existing sockets receive no content, and ordinary reads remain denied until restoration. |
| Export organization tickets | First release permits CSV to editors and managers for one authorized project at a time. Recheck membership and project scope at export time. Downloaded copies are outside TaskFlow’s revocation boundary. |

For membership and role mutations, lock the organization row first, then affected project rows in stable ID order. Re-read authority and last-owner or last-manager counts inside the transaction. Protected content writes take compatible shared locks on those same scope rows before checking grants, allowing concurrent content work while serializing it against revocation. If revocation commits first, the pending write must fail. Audit records commit or roll back with the operation.

## Conversion and proof before release

1. Verify the migration journal in each environment, especially 0002 and the local 0003 collaboration migration. Preserve any applied migration. Keep personal tasks and legacy shared discussions accessible under their current rules.
2. Add the organization foundation behind disabled flags. Deliver one vertical slice with custom creation, workspace switching, invitations, acceptance and removal. Exercise it against a disposable database.
3. Add private organization projects and one complete ticket discussion. Existing tickets stay personal by default. Moving a personal ticket into an organization requires a separate confirmation preview of comments, subtasks and the destination audience. Never import personal work merely because its creator joined an organization.
4. Test an owner, a commenter and an outsider across two organizations. Cover invitation replay and wrong-account acceptance, simultaneous last-owner changes, revocation during a write, rejoin, stale tabs, direct links, SQL-level isolation, aggregate and CSV leakage, and private channel admission. Verify that disabling organization routes leaves legacy personal endpoints unable to return organization data.
5. Review migration SQL separately before staging. Enable broader views only after the isolation tests and a two-account staging walkthrough pass. No new vendor or UI framework is required for the first slice.

### Release evidence

| Gate | Evidence required |
| --- | --- |
| Tenant integrity | Restricted-role database tests reject cross-project parent, follow-up, membership and assignee references even when both projects are in one organization. Missing actor or workspace context denies access. |
| Membership lifecycle | Two independent database connections exercise accept versus revoke, role downgrade versus write, and simultaneous last-owner transfers. Each outcome corresponds to a valid commit order. |
| Privacy and recovery | Verify a viewer cannot download CSV or resolve a thread. After revocation, verify old and new channel joins fail, cached ticket text disappears on denial, and pending invitations cannot reinstate access. Exercise founding-ticket deletion and managerless-project recovery on disposable records. |
| Browser isolation | Two signed-in contexts exercise invite acceptance, workspace switching, direct links, permission loss and reconnect. Include a failed email lookup, wrong-account recovery, keyboard navigation and mobile invitation review. |
| Migration rehearsal | On a disposable copy, reconcile personal ticket IDs, legacy shares and discussion counts before and after backfill. Interrupt and resume the backfill. Verify the feature-off rollback with organization rows present. |
| Hosted verification | Record the staging Worker version and migration journal. Verify private socket authorization and delivery with separate accounts while distinguishing socket events from polling. |

These gates are pending implementation and execution. The review status covers this design document.

## Local implementation status

The first local milestone provides custom organization creation, URL-based workspace selection, member listing, owner-issued invitations, recipient preview and explicit acceptance, revocation, and confirmed member removal. Organizations have a single fixed owner during this milestone. The owner is recorded atomically on the organization row. Other members receive independent membership IDs. The UI currently labels people by account ID. Existing tasks, projects and conversations remain in their existing scope.

The organization switcher sits above the project list in the signed-in sidebar. On first use, a verified account without an owned organization gets **My workspace** and its database-created **General** project. Repeat visits use the existing organization. Joined organizations remain separate. The switcher remembers the last visited workspace and project per account in the current tab, while direct links take precedence. Use **Create or join organization** for onboarding, **Projects** for List and Board views, and **People & invitations** for access management. Personal tasks stay under their own navigation heading. The owner privately shares a code and the recipient pastes it on that page after signing in. This keeps the token out of URLs and authentication redirects. Codes expire in 48 hours; reissuing for the same pending address rotates the code. The server checks verified addresses through Clerk's user identity API. Membership data and invitation state live entirely in TaskFlow.

For an isolated environment, first review migration 0004 and the target journal, including pending 0002 and 0003. Applying migrations requires separate approval. After provisioning, set the Worker variable `ORGANIZATIONS_ENABLED=true` and build Vite with `VITE_ORGANIZATIONS_ENABLED=true`. Both flags default off. Integration tests apply the organization migration only to disposable in-memory PostgreSQL and use a simulated verified-email provider.

Migration 0005 creates a private General project for each existing organization and uses an insert trigger for new organizations. Organization owners can create additional projects and grant editor access to individual organization memberships. Removing a membership removes its project grants. The project switcher stores the selected project in the URL. Projects and their tickets, sprints and epics persist their own status. Sprint and epic records currently track a title and status; scheduling and ticket hierarchy are future work.

Use `npm run build:release` to include organization navigation in a release build. The deployed Worker configuration enables organization endpoints. Local development can override the Worker flag in .dev.vars. Personal task IDs and boards keep their existing scope. Admin roles, owner transfer/recovery, archive/restore and migration of personal content remain subsequent milestones.
