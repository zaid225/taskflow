ALTER TABLE "organization_work_items" ADD COLUMN "triage_accepted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "snoozed_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "work_triage" CHECK ((not "organization_work_items"."triage_accepted" and "organization_work_items"."snoozed_until" is null) or ("organization_work_items"."kind"='ticket' and (not "organization_work_items"."triage_accepted" or "organization_work_items"."snoozed_until" is null)));
--> statement-breakpoint
GRANT SELECT(triage_accepted,snoozed_until), UPDATE(triage_accepted,snoozed_until)
ON public.organization_work_items TO taskflow_runtime;
