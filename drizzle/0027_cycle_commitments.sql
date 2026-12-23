CREATE TABLE "cycle_commitments" (
	"cycle_id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"tickets" jsonb NOT NULL,
	"points" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cycle_commitments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cycle_commitments" ADD CONSTRAINT "cycle_commitments_cycle_id_organization_work_items_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."organization_work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_commitments" ADD CONSTRAINT "cycle_commitments_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cycle_commitments_project" ON "cycle_commitments" USING btree ("project_id");
--> statement-breakpoint
REVOKE ALL ON public.cycle_commitments FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT (cycle_id, project_id, tickets, points) ON public.cycle_commitments TO taskflow_runtime;
CREATE POLICY cycle_commitment_read ON public.cycle_commitments FOR SELECT TO taskflow_runtime
USING (taskflow_org.project_role(project_id) IS NOT NULL);
CREATE POLICY cycle_commitment_record ON public.cycle_commitments FOR INSERT TO taskflow_runtime
WITH CHECK (taskflow_org.project_role(project_id) IS NOT NULL AND EXISTS (
  SELECT FROM public.organization_work_items w
  WHERE w.id = cycle_id AND w.project_id = cycle_commitments.project_id
    AND w.kind = 'sprint' AND w.status = 'in_progress'
));
