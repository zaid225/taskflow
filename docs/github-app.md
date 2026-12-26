# GitHub App for private reviews

Clerk authenticates TaskFlow users. GitHub separately authorizes repository access. The Worker uses an app JWT to verify the configured app and uses the connecting person's GitHub App user token for reads. No personal access token is needed for this path.

## Register the app

Open [GitHub App settings](https://github.com/settings/apps/task-flow-ticketing). Prefer separate development and production registrations. Use these paths with the appropriate origin.

| Setting | Value |
| --- | --- |
| Homepage | https://taskflow.zaidansari2249.workers.dev |
| Hosted redirect URI | https://taskflow.zaidansari2249.workers.dev/api/v1/integrations/github/callback |
| Local redirect URI | http://localhost:8787/api/v1/integrations/github/callback |
| Optional setup URL | https://taskflow.zaidansari2249.workers.dev/api/v1/integrations/github/setup |
| Webhook URL | https://taskflow.zaidansari2249.workers.dev/api/v1/webhooks/github |

Leave wildcard matching, device flow and OAuth during installation off. TaskFlow starts [user authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) separately with state and PKCE. Setup returns to the workspace directory and never binds an installation from a query parameter. Enable expiring user tokens. Grant read-only access to Metadata, Issues and Pull requests. Choose selected repositories. Other accounts can install only if your app registration allows it and their organization approves.

## Worker configuration

Use the ignored root .dev.vars beside wrangler.jsonc. Keep keys out of VITE_ settings, source, chat and screenshots. Copy names from .dev.vars.example. Use the App ID, Client ID, and generated client secret from the same registration for GITHUB_APP_ID, GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET. Set GITHUB_APP_SLUG to task-flow-ticketing for this registration. Check that CLERK_AUTHORIZED_PARTIES includes the exact local origin.

1. Under General scroll below IP allow list to [Private keys](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/managing-private-keys-for-github-apps). Generate a private key and store the downloaded PEM outside this repository. On macOS replace the filename below and run this locally. Paste the single line into GITHUB_PRIVATE_KEY. Base64 is a transport encoding and the result remains secret.

   ```sh
   base64 < "$HOME/Downloads/YOUR-DOWNLOADED-FILE.pem" | tr -d '\n' | pbcopy
   ```

2. Generate a [webhook signing secret](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) with the command below. Paste the same result into GITHUB_WEBHOOK_SECRET and GitHub General → Webhook → Secret. Keep SSL verification on and save changes. Coordinate rotation if a live receiver already exists.

   ```sh
   openssl rand -hex 32 | tr -d '\n' | pbcopy
   ```

3. Run the random command again. Paste this independent value into GITHUB_TOKEN_ENCRYPTION_KEY on the Worker only. Use 64 hex characters. Rotating this key invalidates local connections. Clear the clipboard after pasting with `pbcopy < /dev/null`.
4. Run `npm run check:integrations -- --github` and restart `npm run dev`. The check only validates formats. For hosted use provision separate Cloudflare Worker secrets after deployment approval. Local settings do not configure the hosted Worker. GitHub requires a reachable webhook receiver. Local testing can leave webhook delivery inactive.

## Import an issue

Select the repository and open the GitHub tab to browse open issues. The personal connection uses the signed-in GitHub account. The workspace owner can select Import issue and confirm sharing. TaskFlow checks repository administrator access and re-reads the open issue before saving. The backlog stores the title (including number, limited to 160 characters) and source link, visible to project members even after disconnecting. Review the title before sharing. The issue body stays on GitHub.

Repeating an import for the same project, repository name and issue number returns the linked ticket. Repository renames are not tracked. Imports are snapshots and do not change GitHub issues.

## Verify access

Open the project → More → GitHub → Install on GitHub. Return to TaskFlow, choose Connect GitHub, approve, select the installation and repository, then open a pull request. Verify another account or project cannot use that connection. Disconnect here clears this browser cookie. Revoke the authorization in GitHub under Settings → Applications → Authorized GitHub Apps to remove provider access.

The AES-GCM encrypted HttpOnly cookie is scoped to one Clerk user, workspace and project at a time for at most one hour. Reconnect after expiry. The browser holds encrypted data and never receives a readable access token through the API. The optional legacy shared review token and public issue importer remain separate. Remove legacy shared credentials if personal access is required exclusively.

If GitHub reports missing repository access, confirm both that the App installation includes the repository and that the GitHub account connected in TaskFlow can open it. Use **Reconnect GitHub** if authorization expired or was revoked. For a manual status update from TaskFlow to GitHub, set **Repository permissions → Issues → Read and write**, approve the updated permissions on the installation, then reconnect. Reading and pulling issue status still work with Issues read permission. [GitHub REST troubleshooting](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api)

The initial **Connect GitHub** request verifies the App before sending the browser to GitHub. Worker requests handle redirects manually and keep authorization headers and OAuth credentials on their original endpoints. If a repository moves and GitHub redirects its API request, select the repository again from the installation picker.

Webhooks verify raw bytes with HMAC-SHA256. The default handler acknowledges valid deliveries without writing. Migration 0029 adds an opt-in receipt table for signed issue close and reopen deliveries, with access limited to the Worker's insert function. With `GITHUB_WEBHOOK_INTAKE_ENABLED=true` on an isolated database that has the migration, the Worker acknowledges those events after PostgreSQL stores the receipt. Delivery IDs and exact-body digests make redelivery idempotent. Only IDs, action, digest and arrival time are retained. Failure returns 503 so an operator can identify and redeliver the failed request from GitHub. Reviews still refresh on demand and by polling.

## Automatic inbound status sync

Migration 0030 adds project connections and processing state. Keep both `GITHUB_WEBHOOK_INTAKE_ENABLED` and `GITHUB_AUTOMATIC_SYNC_ENABLED` off in production until the database migrations and staging tests are approved. On an isolated staging deployment, apply 0029 and 0030 after the existing migration journal, set both flags, and subscribe the App webhook to **Issues**. The App needs repository metadata and Issues read access for inbound sync. Installation tokens are minted on the Worker for one verified repository and are used only for reads. [GitHub installation authentication](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation)

A TaskFlow workspace owner with GitHub repository administrator access selects the repository in the project’s GitHub panel and explicitly enables automatic sync. Only one project per installation and repository can receive automatic changes. Disabling automatic sync removes the binding. Disconnecting the personal GitHub session leaves the separate project binding in place.

The scheduled Worker leases up to five deliveries per run, at most one per provider issue, and checks the active binding and current GitHub state before writing. It can close a linked ticket subject to TaskFlow’s prerequisites, and can reopen it only if the prior automatic close still matches its revision. It leaves manually closed and cancelled tickets alone. Receipts from before the current binding do not change a project. Failed fetches are retried up to four times, and the scheduler prunes terminal receipts after 30 days. Automatic reopen requires the original close receipt to still be available. A repository rename requires a new connection. When GitHub sends a signed uninstall or suspension event, the Worker confirms the current installation state with GitHub before removing matching bindings. A delayed event for an active installation leaves its bindings in place. A temporary verification failure returns 503 for operator redelivery. After reinstallation or unsuspension, the workspace owner must explicitly enable sync again. For a signed repository removal delivery, TaskFlow checks only matching bindings for that installation. It asks GitHub whether each repository is still installed, leaves restored access in place, and unlinks confirmed removals. Provider errors leave bindings in place for redelivery. A delivery affecting more than 20 linked repositories requires disconnecting those repositories in their projects. Scoped provider checks still prevent issue writes after access is removed. [GitHub repository installation API](https://docs.github.com/en/rest/apps/apps#get-a-repository-installation-for-the-authenticated-app)

On staging, verify redelivery, stale local edits, individual repository removal, installation suspension and deletion, and isolation across separate owner accounts. Under **Automatic status updates → Sync activity**, the workspace owner can refresh the ten most recent deliveries for the current binding. Each row shows the issue number, event, arrival time and processing result. The screen never displays delivery bodies or credentials. Unlinked projects and older bindings do not expose their receipts. Automatic outbound writes remain open. Manual two-way comparison remains available. See [GitHub webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks).
