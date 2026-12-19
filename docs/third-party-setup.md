# TaskFlow integration setup and affordable plans

Use a development Clerk instance and isolated Supabase project for tests. Keep existing working values. Edit files beside package.json and wrangler.jsonc. Never send keys in chat, screenshots or Git. Copy individual missing names from [.env.example](../.env.example) and [.dev.vars.example](../.dev.vars.example). Do not overwrite either local file with a template.

## Start here

1. For live inbox updates, add **VITE_SUPABASE_PUBLISHABLE_KEY** in **.env.local**. Follow section 2 before relying on delivery.
2. For paid checkout, add the **three Razorpay test settings** in **.dev.vars** from section 4. Checkout is optional.
3. For private pull requests, use section 5. Skip AI until you want paid model usage. Custom statuses, cycle rollover, triage and roadmap need no additional vendor keys.
4. Restart the integrated server after edits. Use a second terminal for checks.

```sh
git check-ignore .env .env.local .dev.vars prod-ca-2021.crt
npm run check:notifications
npm run dev
```

Open http://localhost:8787. Use that same origin throughout login. The notification check validates local configuration only. It can report missing optional settings while polling still works.

| Location | Purpose |
|---|---|
| .env.local | Public Vite settings. Every VITE_ value can reach the browser. Check .env and shell overrides if values conflict. |
| .dev.vars | Local Worker configuration and private credentials. Vite cannot read browser settings from here. |
| .env | MIGRATION_DATABASE_URL for approved administrative operations only. An existing public VITE_CLERK_PUBLISHABLE_KEY here can stay. |
| Cloudflare | Build with public Vite settings, configure private [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) separately and bind HYPERDRIVE. Never upload a whole local file. |

## 1. Authentication and database

- In the [Clerk Dashboard](https://dashboard.clerk.com), select the development application and open API Keys. Use one instance for browser VITE_CLERK_PUBLISHABLE_KEY and Worker CLERK_PUBLISHABLE_KEY. Put its CLERK_SECRET_KEY only in the Worker. Set APP_ENV=development and CLERK_AUTHORIZED_PARTIES=http://localhost:8787. Separate additional exact origins with commas and omit paths and trailing slashes.
- Enable email and password, email verification by code and password recovery. Under SSO connections enable Google for signup and sign-in. If custom Google OAuth credentials are needed, register Clerk's displayed redirect URI in Google Cloud and enter the client credentials in Clerk. TaskFlow handles the return at /sso-callback. Keep the custom /sign-in and /sign-up pages. Test signup, recovery and Google separately.
- Supabase → Connect → direct PostgreSQL connection. For DATABASE_URL use the restricted taskflow_runtime login, its own URL-encoded password, the database name and port shown, and sslmode=verify-full. Download the matching CA from database SSL settings. The dev command uses prod-ca-2021.crt in the project root. See [backend setup](backend.md) for role and policy prerequisites.
- Hosted configuration requires APP_ENV=production, matching hosted Clerk keys, the exact hosted HTTPS origin in CLERK_AUTHORIZED_PARTIES and cache-disabled HYPERDRIVE with verified TLS and restricted credentials. Keep both database URLs out of the hosted Worker. Check the target schema before enabling flags.

## 2. Supabase Realtime and notifications

1. Select the Supabase project containing the workspace database. Open Settings → [API Keys](https://supabase.com/docs/guides/api/api-keys). Copy the publishable key beginning with sb_publishable_. Keep secret and service-role keys out of Vite.
2. In Clerk activate the Supabase integration and copy its domain. In Supabase Authentication → Third-party Auth add Clerk with that domain. Verify the authenticated role claim using the [native integration instructions](https://supabase.com/docs/guides/auth/third-party/clerk). Keep Clerk as the login provider.
3. Confirm the administrator has reviewed and installed [workspace channel policies](../scripts/sql/taskflow-workspace-realtime.sql) for this project. Private [Realtime authorization](https://supabase.com/docs/guides/realtime/authorization) is separate from the Drizzle journal. The [personal discussion script](../scripts/sql/taskflow-discussion-realtime.sql) is separate too. Obtain approval before any SQL changes.
4. Set these **public** entries in .env.local, replacing the two placeholders. Use the HTTPS project root, without any storage path. Leave the Realtime flag false for 30-second foreground polling until private policies are ready.

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
VITE_WORKSPACE_REALTIME_ENABLED=true
VITE_ISSUE_ALERTS_ENABLED=true
```

5. Persistent alerts need migration 0013 and ISSUE_ALERTS_ENABLED=true in the Worker. Keep the existing VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY pair and a VAPID_SUBJECT using a monitored mailto address or HTTPS URL. These are Web Push credentials, independent of Supabase. Keep the private key secret. Rotation can require resubscribing devices.
6. Restart and rerun the check. With two authorized test accounts in one project, send a comment and verify the recipient refreshes. Verify an unrelated account gets nothing. Inbox → Preferences → enable browser notifications → Send test push. Check actual OS delivery. A local preview skips the gateway. Test the five-minute reminder schedule separately. See [delivery troubleshooting](workspace-realtime.md).

## 3. Private images

Open Supabase Storage → S3 configuration. Reuse the existing [S3 access keys](https://supabase.com/docs/guides/storage/s3/authentication) or securely save a new pair if missing. Copy the endpoint ending in /storage/v1/s3 to Worker SUPABASE_URL and the displayed region to SUPABASE_BUCKET_REGION. Use SUPABASE_STORAGE_ACCESS_KEY_ID and SUPABASE_STORAGE_SECRET_KEY for that pair. These credentials have broad storage access.

Verify private buckets and image/png limits in Storage. Use taskflow-workspace-logos at 307200 bytes and taskflow-issue-images at 1048576 bytes. Only enable ISSUE_IMAGES_ENABLED=true after verifying the latter. Run the read-only logo check below. Confirm bucket privacy separately in the dashboard.

```sh
node --env-file=.dev.vars scripts/workspace-storage.mjs
```

## 4. Razorpay annual subscription

1. In the [Razorpay Dashboard](https://dashboard.razorpay.com) switch to Test Mode. Enable Subscriptions if available. In Subscriptions → Plans create a [yearly plan](https://razorpay.com/docs/api/payments/subscriptions/create-plan/) with interval 1, INR and **₹12** in rupees or **1200** in API paise. Verify the final total and copy the plan ID.
2. Under Account & Settings → API Keys obtain a test key pair. Save the secret securely when generated. Do not regenerate a working key used by another app.
3. Set only these Worker fields for billing, replacing placeholders with matching test values.

```dotenv
RAZORPAY_MODE=test
RAZORPAY_KEY_ID=YOUR_TEST_KEY_ID
RAZORPAY_KEY_SECRET=YOUR_TEST_SECRET
RAZORPAY_PLAN_ID=YOUR_TEST_PLAN_ID
```

4. After verifying migration 0010 in staging, sign in as an organization owner → Organization settings → Plan & billing. Test hosted checkout, cancellation, resume, invoices and renewal stopping in sandbox. Verify an ordinary member cannot subscribe. Check provider status after returning.
5. The code requests five annual cycles. There is no webhook receiver to configure yet. Before live billing add signed, idempotent webhook reconciliation and verify account eligibility, actual fees, taxes, renewal and refund handling. See [billing details](annual-billing.md).

## 5. GitHub private reviews

Use the [personal GitHub App connection](github-app.md) for per-user access. The following shared token is optional.

### Legacy shared reviews

### Get the complete token

1. Sign in as a GitHub user with access to the target repository. Open [New fine-grained personal access token](https://github.com/settings/personal-access-tokens/new). The manual path is profile photo → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
2. Name it TaskFlow reviews and choose a short expiry such as 30 days. Set a renewal reminder. Under Resource owner select the GitHub account or organization that owns the repository.
3. Under Repository access choose Only select repositories and select exactly the intended repository. Under Permissions → Add permissions → Repository permissions, select **Pull requests → Read-only**. Leave required Metadata access in place. No write, administration or workflow permissions are needed for [listing reviews](https://docs.github.com/en/rest/pulls/reviews#list-reviews-for-a-pull-request).
4. Generate the token. Use the copy button on the success page immediately and save it in your password manager. Paste the complete value including github_pat_ into the ignored root .dev.vars. Never paste it into a TaskFlow form or a chat. If the page now shows a masked value, token name or ID, create a replacement. Check whether other tools rely on the old token before revoking it. Revoke exposed credentials promptly.
5. If the organization is missing, check your membership and its token policy. If the repository is missing, recheck the resource owner. A pending token requires organization approval for private access. See [GitHub token management](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

### Bind one trusted project

Open TaskFlow as the workspace owner → Projects → target project → GitHub → Set up private GitHub reviews. Copy the project UUID. It also appears in the project query parameter. All authorized TaskFlow project users can read this metadata, including people without individual GitHub accounts. Review project membership first.

Edit the existing entries once. Replace the repository example if targeting another repository. Only the token value goes after the equals sign, without Bearer, spaces or ellipses.

```dotenv
GITHUB_REVIEW_PROJECT=YOUR_TASKFLOW_PROJECT_UUID
GITHUB_REVIEW_REPOSITORY=zaid225/taskflow
GITHUB_REVIEW_TOKEN=
```

Restart the integrated server. Open the project GitHub tab and choose Sync reviews. Select an open pull request to read reviewer names, states and dates. An empty list is possible. Compare with the same repository in GitHub. Check that a different TaskFlow project cannot retrieve the data. The public repository import form is independent. Private reviews use one fixed Worker binding and one-minute polling. Webhook synchronization and write-back are pending.

| Symptom | What to check |
|---|---|
| Setup still appears | Root .dev.vars, exact project UUID, token presence and server restart |
| Token rejected | Full value, expiration, revocation and accidental whitespace |
| Access error | Repository spelling, pull number, selected repository, permissions, organization approval |
| Rate limit | Wait for GitHub to reset the limit and use Sync reviews |

## 6. OpenRouter planning

1. Open [OpenRouter API keys](https://openrouter.ai/settings/keys). Create a dedicated inference key with a small credit cap. Copy it immediately to a password manager. Use a replacement if you lose the value. See [authentication](https://openrouter.ai/docs/api/reference/authentication).
2. In the [model catalog](https://openrouter.ai/models) filter for Structured Outputs and copy a complete model ID, including the provider prefix. Check pricing. A :free suffix works only on a listed free variant with compatible endpoints. TaskFlow requires [strict JSON Schema](https://openrouter.ai/docs/guides/features/structured-outputs), disallows fallback routing and requests providers that exclude training use. This can narrow model availability. Review data retention settings before sharing sensitive briefs.
3. Edit the root .dev.vars. Use APP_ENV=development and the existing local database configuration without Hyperdrive. Replace the model placeholder. Keep planning off while checking setup. The old OPENAI variables are ignored.

```dotenv
AI_PLANNING_ENABLED=false
OPENROUTER_API_KEY=
OPENROUTER_PLANNING_MODEL=PROVIDER/MODEL
```

4. Run the offline format check. Missing optional settings produce a nonzero exit. It cannot validate a secret against the provider. Set AI_PLANNING_ENABLED=true only when ready for potentially billable requests. Restart the server after changes.

```sh
npm run check:integrations
npm run dev
```

5. Open http://localhost:8787/workflows and choose AI Planning Studio. Availability checks use only local settings. Manual editing and deterministic examples remain available without a key. To make a real request, review the brief and selected context, consent and submit once. Review the proposal before applying it. Keep workflow ticket creation off during testing.
6. If generation fails, check the key, credits, exact model ID, strict schema support and routing restrictions. For rate limits wait before retrying. Cancellation may occur after a provider has begun billing. Keep keys server-side. See [AI planning](ai-planning.md) for the data flow and limits.

## Feature prerequisites

Verify applied history on the target database first. Files in the repository do not prove installation.

| Capability | Required settings |
|---|---|
| Organizations | ORGANIZATIONS_ENABLED and VITE_ORGANIZATIONS_ENABLED. The dev and release scripts enable the browser flag by default. |
| Personal subtasks | 0002 and VITE_SUBTASKS_ENABLED |
| Personal collaboration | 0003, COLLABORATION_ENABLED and VITE_COLLABORATION_ENABLED |
| Issue workflow | 0012 and ISSUE_WORKFLOW_ENABLED |
| Team workflows | Through 0017 and WORKSPACE_TEAMS_ENABLED with issue workflow enabled |
| Team spaces and latest planning changes | Through 0020 and TEAM_SPACES_ENABLED with both preceding Worker flags |
| Workflow ticket creation | Keep VITE_WORKFLOW_TASK_CREATION false outside an isolated backend |

## Affordable pricing proposal

[Linear pricing](https://linear.app/pricing) separates Free, Basic and Business capabilities. TaskFlow can keep a single annual workspace price so adding a teammate does not trigger an unexpected charge.

| Plan | Price per organization | Offering |
|---|---:|---|
| Free | ₹0 | Keep current core issue, project and collaboration access |
| Pro introductory | ₹12/year | Existing owner project report and free features |
| Team proposal | ₹99/year | Up to ten seats, shared views and cycle reporting |
| Business proposal | ₹299/year | Up to thirty seats, audit history and advanced automation controls |

Only the introductory subscription has a checkout implementation. Team and Business are proposals. No new limits or paywalls are active. Measure storage, delivery, payment and support costs before promising these rates. Keep paid model use separately metered. New tiers require server-side entitlements and separate verified plan IDs before sale.
