ALTER TABLE "organization_work_items" ADD COLUMN "lane_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "duplicate_of" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "work_project_issue" ON "organization_work_items" USING btree ("project_id","id");--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "work_duplicate_target" FOREIGN KEY ("project_id","duplicate_of") REFERENCES "public"."organization_work_items"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "work_duplicate" CHECK ("organization_work_items"."duplicate_of" is null or ("organization_work_items"."kind"='ticket' and "organization_work_items"."duplicate_of"<>"organization_work_items"."id" and "organization_work_items"."stage" is not distinct from 'cancelled'));
--> statement-breakpoint
GRANT SELECT(lane_id,duplicate_of), UPDATE(lane_id,duplicate_of)
ON public.organization_work_items TO taskflow_runtime;
