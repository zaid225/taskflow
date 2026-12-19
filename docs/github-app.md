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

Webhooks verify raw bytes with HMAC-SHA256 and acknowledge valid deliveries only. Reviews refresh on demand and by polling. No automatic issue synchronization, persistent project installation mapping, AI processing of private content or GitHub writes are enabled. Before adding webhook effects, require persistent delivery deduplication, repository authorization and uninstall handling.
