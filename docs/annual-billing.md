# TaskFlow annual billing

Organization owners can open Organization settings → Plan & billing. Existing free features stay available. The proposed Pro feature is an owner-only report of ticket completion, remaining estimates and unassigned open work by project. Pricing is per organization, independent of team size.

## Sandbox setup

1. Review the database journal through 0010. Apply only after approval on an isolated staging database. The project features also need 0006–0009 and the private [Supabase bucket](storage.md) documented in [Project planning](project-planning.md).
2. Enable subscriptions in Razorpay test mode. Create a [plan](https://razorpay.com/docs/api/payments/subscriptions/create-plan/) with period yearly, interval 1, amount 1200 paise, currency INR. Verify the final checkout total is ₹12 including applicable taxes. Keep the same plan ID while customers are subscribed.
3. Set RAZORPAY_MODE to test in the local Worker environment. Add matching RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_PLAN_ID through the Worker secret configuration. Never supply these through Vite or commit them. Missing settings disable checkout. Live mode requires explicit live credentials and APP_ENV set to production.
4. Use a test organization and the owner account. Review the price, create checkout, follow the Razorpay-hosted link and authorize using sandbox details. Return to TaskFlow and check status. Test dismissal and resuming, failure, duplicate clicks, payment, expiration, stopping renewal, and an excluded editor. A successful redirect alone grants nothing.

Run `npm run check:integrations -- --razorpay` for local format checks or `npm run check:integrations -- --verify-plan` to confirm Razorpay accepts the credentials and returns the expected ₹12 annual INR plan. The second command makes one read-only provider request and prints the mode and price. It cannot confirm the final checkout total or webhook delivery.

## Hosted checkout

The deployed Worker reads its own Cloudflare bindings. If billing shows **Checkout setup pending**, check Workers & Pages → taskflow → Settings → Variables and Secrets. For live billing, set `APP_ENV=production` and `RAZORPAY_MODE=live` and supply the matching `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_PLAN_ID`. The plan must be configured in Razorpay Live Mode for INR 1200 paise every year. Use the Secret type for the key secret. Use a separate test deployment and test credentials for sandbox payments. Local `.dev.vars` values apply to local development.

## Verification and recovery

The owner routes are GET /api/v1/organizations/:org/billing and POST under /subscribe or /cancel with explicit confirmation. No client amount, provider ID or role is accepted. The server checks [plan details](https://razorpay.com/docs/api/payments/subscriptions/fetch-a-plan/) before [creating a subscription](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) for one unit and up to five annual payments. The authorization link expires after one day. [Stop renewal](https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription/) requests cancellation at the end of the paid period.

An owner-only RLS table stores the current subscription reference per organization and mode, plus the cancellation-request timestamp. Database transactions finish before provider calls. A committed reservation blocks duplicate creation. After Razorpay returns a verified subscription ID, the Worker can retry attaching that same ID once if the database write result is uncertain. If the provider POST fails or the reference still cannot be attached, any blank reservation blocks subsequent attempts. An operator must reconcile against Razorpay using the taskflow_org note and merchant records before repairing that row. Never blindly retry or delete the reservation. No automatic history of replaced subscription references is kept.

The Worker [fetches the subscription](https://razorpay.com/docs/api/payments/subscriptions/fetch-subscription-id) on demand before returning the report. A paid cycle with unexpired coverage is required. Test and live records are separate. Signed subscription webhooks can reconcile status when workspace events and the webhook secret are configured. Background reconciliation, refund handling, tax invoicing and dunning automation remain open. Before accepting money, test end-of-cycle cancellation and renewals with the merchant account, verify checkout host and fees, reconcile refunds and disputes, publish payment terms and provide a support contact. The automated suite mocks Razorpay.

## Billing history

Owners can open Plan & billing directly in the organization sidebar. GET `/api/v1/organizations/:org/billing/invoices` takes the subscription ID from the owner-protected record, checks its configured plan and requests [Razorpay subscription invoices](https://razorpay.com/docs/api/payments/subscriptions/fetch-invoices). Every result must belong to the same subscription and use INR. The Worker checks ownership and the stored reference again before responding with a private, non-cacheable result. Customer and payment identifiers are omitted. Only paid invoices with an HTTPS link on rzp.io offer a receipt link.

History covers the latest provider page for the current subscription. Replaced subscriptions, refunds and disputes need merchant-side reconciliation. Refresh invoices independently if the provider is unavailable. On staging, check a paid test invoice, an empty subscription, an expired subscription and a non-owner account. Confirm that switching organizations never carries over a receipt.

Opening the hosted link starts a two-minute verification window. While the billing page is visible it requests status every ten seconds during created or authenticated states. A temporary network or service error keeps the existing verification window running and shows a retry message. Returning to the tab can also refresh status. A status change reloads invoices. If the window expires, use Check status. Only the Worker can verify payment and unlock the report. This polling does not reconcile webhook deliveries.


## Proposed tier pricing and checkout

The billing page lists Free at ₹0 and the introductory Pro plan at ₹12 per workspace per year. The introductory plan applies to existing and new customers. Basic and Business require approved fixed INR prices per seat and matching Razorpay plans before they can appear in checkout.

Create separate Razorpay test plans for the selected prices and intervals. The backend must bind each public tier to an allowlisted plan ID, validate amount, currency and billing interval before starting checkout, and snapshot the billable seat count. Keep the original provider plan ID valid for existing subscriptions so cancellation, invoices and webhook processing continue after a plan is retired from sale. Test subscription creation, cancellation, and duplicate or delayed webhook delivery before enabling live checkout. See [Razorpay plan creation](https://razorpay.com/docs/api/payments/subscriptions/create-plan).

For webhook reconciliation, configure the Razorpay subscription webhook at `/api/v1/webhooks/razorpay` with the matching `RAZORPAY_WEBHOOK_SECRET` in the Worker and enable `WORKSPACE_EVENTS_ENABLED` on a database with the billing-event migration applied.


## Checkout flow and capacity

The billing page shows current access and the subscription state separately. The ₹12 plan is per workspace. The reviewed price, annual interval and maximum number of charges appear before the owner consents. Once a checkout link is ready, a dedicated payment section shows the INR total and opens Razorpay in a new tab.

The Cloudflare Worker is the request entry point. It verifies the Clerk session and organization ownership. PostgreSQL commits the unique workspace-and-mode reservation before the Worker calls Razorpay. A second request reuses the saved link or waits for the reservation to resolve. A provider timeout leaves the reservation in place for merchant reconciliation. The owner’s return to TaskFlow triggers bounded status polling. The Worker reads Razorpay before granting paid access, and signed webhooks can record status receipts independently.

Booking inventory and expiring seat locks serve a separate use case. TaskFlow sells a workspace subscription with no finite inventory, so PostgreSQL supplies the concurrency guard. If payment follow-up work later needs asynchronous delivery, commit an outbox row with the billing state change, then dispatch idempotent jobs from that durable record. Add traffic admission controls when measured demand or provider limits warrant them.
