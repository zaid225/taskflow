CREATE TABLE "cycle_closures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"source" uuid NOT NULL,
	"target" uuid NOT NULL,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"summary" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cycle_closures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cycle_closures" ADD CONSTRAINT "cycle_closures_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cycle_closures_project_time" ON "cycle_closures" USING btree ("project_id","closed_at","id");
--> statement-breakpoint
REVOKE ALL ON public.cycle_closures FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT (project_id, source, target, summary) ON public.cycle_closures TO taskflow_runtime;
CREATE POLICY cycle_closures_read ON public.cycle_closures FOR SELECT TO taskflow_runtime
USING (taskflow_org.project_role(project_id) IS NOT NULL);
CREATE POLICY cycle_closures_record ON public.cycle_closures FOR INSERT TO taskflow_runtime
WITH CHECK (taskflow_org.project_role(project_id) IS NOT NULL AND source <> target
  AND EXISTS (SELECT FROM public.organization_work_items w
    WHERE w.id = source AND w.project_id = cycle_closures.project_id AND w.kind = 'sprint' AND w.status = 'done')
  AND EXISTS (SELECT FROM public.organization_work_items w
    WHERE w.id = target AND w.project_id = cycle_closures.project_id AND w.kind = 'sprint'));
