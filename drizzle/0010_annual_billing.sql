CREATE TABLE "organization_billing" (
	"org_id" uuid NOT NULL,
	"mode" varchar(4) NOT NULL,
	"subscription" varchar(64),
	"cancellation" timestamp with time zone,
	CONSTRAINT "billing_mode" CHECK ("organization_billing"."mode" in ('test','live'))
);
--> statement-breakpoint
ALTER TABLE "organization_billing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_billing" ADD CONSTRAINT "organization_billing_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_scope" ON "organization_billing" USING btree ("org_id","mode");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_subscription" ON "organization_billing" USING btree ("subscription");
--> statement-breakpoint
REVOKE ALL ON public.organization_billing FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT, UPDATE(subscription,cancellation) ON public.organization_billing TO taskflow_runtime;
CREATE POLICY organization_billing_owner ON public.organization_billing FOR ALL TO taskflow_runtime
USING (taskflow_org.role_for(org_id)='owner')
WITH CHECK (taskflow_org.role_for(org_id)='owner');
