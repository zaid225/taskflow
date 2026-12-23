# AI Planning Studio

Open **AI Planning Studio** within the authenticated `/workflows` page. The manual V4 canvas, local drafts, templates, graph validation and ticket review still operate with the provider disabled. The built-in authentication example is a deterministic preview. It uses no provider request.

## Local configuration

Use an isolated development workspace for testing. The following settings belong in the ignored Worker `.dev.vars` file. Keep the planning flag false until you intend to enable the provider.

| Worker setting | Purpose |
| --- | --- |
| `APP_ENV` | Must be `development` |
| `AI_PLANNING_ENABLED` | Set to `true` when ready to permit local provider requests |
| `OPENROUTER_API_KEY` | Server-side OpenRouter API key |
| `OPENROUTER_PLANNING_MODEL` | `google/gemini-2.5-flash-lite` is the example model. Alternatives need strict structured output support via OpenRouter chat completions |

Restart the local server after changing these settings and use the configured Clerk account on `http://localhost:8787`. Keep OpenRouter credentials out of Vite variables and browser storage. The route also checks for a loopback hostname and the absence of a Hyperdrive binding. Existing Clerk origin and session checks still apply. Leave V4's `VITE_WORKFLOW_TASK_CREATION` flag off when testing planning.

The status request reports local configuration and the selected model without calling OpenRouter or returning the API key. Availability does not verify provider access or funds. For the existing Gemini shortcut, run `npm run dev:gemini` to opt in for the local process. Each generation or refinement requires explicit consent for one potentially billable request and a separate action button. The client resets consent after sending. Cancellation stops the local request and signals the upstream fetch. An upstream service may already have started processing the request.

## Request and response

Clerk protects `GET /api/v1/workflows/ai/status` and `POST /api/v1/workflows/ai/plan`. The [shared schemas](../shared/workflows/ai-planning.ts) define the API. The POST expects JSON containing the action, affirmative consent, bounded brief fields, a maximum task count of 1–16, and a limited snapshot for actions that refine a selection. The provider receives the brief plus up to eight selected steps and the links between those steps. Unselected step text, task data, owner IDs, session data and canvas notes are excluded from the provider payload.

The Worker calls the [OpenRouter chat API](https://openrouter.ai/docs/guides/features/structured-outputs) with strict JSON Schema in `response_format`, required parameter support, training opt-out routing, no tools, a 4,000-output-token limit, and a 25-second timeout. Runtime Zod validation checks size, allowed fields, references and labels. The normalizer assigns trusted UUIDs for new steps and edges, and V4 graph validation checks the resulting graph before the Worker sends it to the client. Refusals, invalid output, and provider errors return sanitized messages.

## Review and history

Review shows a separate visual graph, proposed steps and edges, deterministic dependency findings, and suggested risks and assumptions. Edit the proposed fields before applying. Replace and restore require confirmation. Merge appends a validated component and rejects graph collisions. Refinement preserves unrelated nodes and edges, and a changed source canvas requires a fresh proposal. Breakdown can add connected Task steps, while dependency suggestions can only add links within the selected scope. Risk review proposes notes. Simplification suggests wording changes and keeps graph structure intact.

Approval makes one undoable change and records a versioned snapshot for the current account in the browser. History can be compared, restored, exported, and deleted. The history stores approved graphs and a short summary instead of the original brief or provider instructions. Credential pattern checks are a safeguard, and users should keep private values out of all planning text.

Creating tasks still requires **Generate Ticket Drafts**, V4 review, and explicit task-creation confirmation. AI steps have no permission to call the task API or write SQL.

## Local protection and staging review

A request is capped at 96 KiB and the upstream response at 128 KiB. Proposals are capped at 24 nodes and 48 edges. The local Worker limits each account to five requests per minute, with at most 20 requests per minute per process, one simultaneous call per account, and two per process. Those counters reset when the process restarts and do not enforce a global quota across isolates.

Run the automated suite with mocked transports and the flag off. For staging, use an isolated database and test accounts, verify disabled and missing-key states, review the deterministic example, and exercise both merge and replace before enabling a real provider. Obtain explicit approval before a live call. Verify the configured model, usage reporting and cancellation behavior with a small brief. Before a production rollout, review durable quotas, provider spend limits, data retention, observability without prompt logging, and abuse controls. Production release requires separate approval.
