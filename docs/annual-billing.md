# TaskFlow annual billing

Organization owners can open Organization settings → Plan & billing. Existing free features stay available. The proposed Pro feature is an owner-only report of ticket completion, remaining estimates and unassigned open work by project. Pricing is per organization, independent of team size.

## Sandbox setup

1. Review the database journal through 0010. Apply only after approval on an isolated staging database. The project features also need 0006–0009 and the private [Supabase bucket](storage.md) documented in [Project planning](project-planning.md).
2. Enable subscriptions in Razorpay test mode. Create a [plan](https://razorpay.com/docs/api/payments/subscriptions/create-plan/) with period yearly, interval 1, amount 1200 paise, currency INR. Verify the final checkout total is ₹12 including applicable taxes. Keep the same plan ID while customers are subscribed.
3. Set RAZORPAY_MODE to test in the local Worker environment. Add matching RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_PLAN_ID through the Worker secret configuration. Never supply these through Vite or commit them. Missing settings disable checkout. Live mode requires explicit live credentials and APP_ENV set to production.
4. Use a test organization and the owner account. Review the price, create checkout, follow the Razorpay-hosted link and authorize using sandbox details. Return to TaskFlow and check status. Test dismissal and resuming, failure, duplicate clicks, payment, expiration, stopping renewal, and an excluded editor. A successful redirect alone grants nothing.

## Verification and recovery

The owner routes are GET /api/v1/organizations/:org/billing and POST under /subscribe or /cancel with explicit confirmation. No client amount, provider ID or role is accepted. The server checks [plan details](https://razorpay.com/docs/api/payments/subscriptions/fetch-a-plan/) before [creating a subscription](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) for one unit and up to five annual payments. The authorization link expires after one day. [Stop renewal](https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription/) requests cancellation at the end of the paid period.

An owner-only RLS table stores the current subscription reference per organization and mode, plus the cancellation-request timestamp. Database transactions finish before provider calls. A committed reservation blocks duplicate creation. If the provider POST fails or the reference cannot be attached, a blank reservation blocks all subsequent attempts. An operator must reconcile against Razorpay using the taskflow_org note and merchant records before repairing that row. Never blindly retry or delete the reservation. No automatic history of replaced subscription references is kept.

The Worker [fetches the subscription](https://razorpay.com/docs/api/payments/subscriptions/fetch-subscription-id) on demand before returning the report. A paid cycle with unexpired coverage is required. Test and live records are separate. There is no webhook receiver, background reconciliation, refund handling, tax invoicing or dunning automation. Before accepting money, test end-of-cycle cancellation and renewals with the merchant account, verify checkout host and fees, reconcile refunds and disputes, publish payment terms and provide a support contact. The automated suite mocks Razorpay.

## Billing history

Owners can open Plan & billing directly in the organization sidebar. GET `/api/v1/organizations/:org/billing/invoices` takes the subscription ID from the owner-protected record, checks its configured plan and requests [Razorpay subscription invoices](https://razorpay.com/docs/api/payments/subscriptions/fetch-invoices). Every result must belong to the same subscription and use INR. The Worker checks ownership and the stored reference again before responding with a private, non-cacheable result. Customer and payment identifiers are omitted. Only paid invoices with an HTTPS link on rzp.io offer a receipt link.

History covers the latest provider page for the current subscription. Replaced subscriptions, refunds and disputes need merchant-side reconciliation. Refresh invoices independently if the provider is unavailable. On staging, check a paid test invoice, an empty subscription, an expired subscription and a non-owner account. Confirm that switching organizations never carries over a receipt.

Opening the hosted link starts a two-minute verification window. While the billing page is visible it requests status every ten seconds during created or authenticated states. Returning to the tab can also refresh status. A status change reloads invoices. If the window expires, use Check status. Only the Worker can verify payment and unlock the report. This polling does not reconcile webhook deliveries.
