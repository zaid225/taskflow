CREATE TABLE "cycle_scope_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"ticket" uuid NOT NULL,
	"title" varchar(160) NOT NULL,
	"from_cycle" uuid,
	"to_cycle" uuid,
	"rollover" boolean NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycle_scope_must_change" CHECK ("cycle_scope_events"."from_cycle" is distinct from "cycle_scope_events"."to_cycle")
);
--> statement-breakpoint
ALTER TABLE "cycle_scope_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cycle_scope_events" ADD CONSTRAINT "cycle_scope_events_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cycle_scope_events_project_time" ON "cycle_scope_events" USING btree ("project_id","at","id");
--> statement-breakpoint
REVOKE ALL ON public.cycle_scope_events FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT (project_id, ticket, title, from_cycle, to_cycle, rollover)
  ON public.cycle_scope_events TO taskflow_runtime;
CREATE POLICY cycle_scope_events_read ON public.cycle_scope_events FOR SELECT TO taskflow_runtime
USING (taskflow_org.project_role(project_id) IS NOT NULL);
CREATE POLICY cycle_scope_events_record ON public.cycle_scope_events FOR INSERT TO taskflow_runtime
WITH CHECK (taskflow_org.project_role(project_id) IS NOT NULL
  AND EXISTS (SELECT FROM public.organization_work_items w
    WHERE w.id = ticket AND w.project_id = cycle_scope_events.project_id AND w.kind = 'ticket')
  AND (from_cycle IS NULL OR EXISTS (SELECT FROM public.organization_work_items w
    WHERE w.id = from_cycle AND w.project_id = cycle_scope_events.project_id AND w.kind = 'sprint'))
  AND (to_cycle IS NULL OR EXISTS (SELECT FROM public.organization_work_items w
    WHERE w.id = to_cycle AND w.project_id = cycle_scope_events.project_id AND w.kind = 'sprint')));
