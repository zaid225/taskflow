CREATE TABLE "issue_subscriptions" (
	"actor" varchar(255) NOT NULL,
	"item" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "stage" varchar(16);--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "blockers" uuid[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "issue_subscriptions" ADD CONSTRAINT "issue_subscriptions_item_organization_work_items_id_fk" FOREIGN KEY ("item") REFERENCES "public"."organization_work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "issue_subscription_actor_item" ON "issue_subscriptions" USING btree ("actor","item");--> statement-breakpoint
CREATE INDEX "work_parent_idx" ON "organization_work_items" USING btree ("project_id","parent_id");--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "work_stage" CHECK ("organization_work_items"."stage" in ('backlog','in_review','cancelled'));--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "work_blockers" CHECK (cardinality("organization_work_items"."blockers") <= 24);
--> statement-breakpoint
REVOKE ALL ON public.issue_subscriptions FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT, DELETE ON public.issue_subscriptions TO taskflow_runtime;
GRANT SELECT(stage,parent_id,blockers), UPDATE(stage,parent_id,blockers) ON public.organization_work_items TO taskflow_runtime;
CREATE POLICY own_subscription ON public.issue_subscriptions FOR ALL TO taskflow_runtime
USING (actor=nullif(current_setting('taskflow.clerk_user_id',true),'')
  AND EXISTS (SELECT FROM public.organization_work_items i WHERE i.id=item))
WITH CHECK (actor=nullif(current_setting('taskflow.clerk_user_id',true),'')
  AND EXISTS (SELECT FROM public.organization_work_items i WHERE i.id=item));
