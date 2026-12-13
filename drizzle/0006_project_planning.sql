CREATE TABLE "project_repositories" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"repository" varchar(140) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_repositories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_ticket_plans" (
	"ticket" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"sprint" uuid,
	"epic" uuid,
	"source" varchar(180)
);
--> statement-breakpoint
ALTER TABLE "project_ticket_plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_repositories" ADD CONSTRAINT "project_repositories_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_ticket_plans" ADD CONSTRAINT "project_ticket_plans_ticket_organization_work_items_id_fk" FOREIGN KEY ("ticket") REFERENCES "public"."organization_work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_ticket_plans" ADD CONSTRAINT "project_ticket_plans_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_ticket_plans" ADD CONSTRAINT "project_ticket_plans_sprint_organization_work_items_id_fk" FOREIGN KEY ("sprint") REFERENCES "public"."organization_work_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_ticket_plans" ADD CONSTRAINT "project_ticket_plans_epic_organization_work_items_id_fk" FOREIGN KEY ("epic") REFERENCES "public"."organization_work_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_source_unique" ON "project_ticket_plans" USING btree ("project_id","source");
--> statement-breakpoint
REVOKE ALL ON public.project_repositories, public.project_ticket_plans FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT, UPDATE(repository), DELETE ON public.project_repositories TO taskflow_runtime;
GRANT SELECT, INSERT, UPDATE(sprint,epic) ON public.project_ticket_plans TO taskflow_runtime;
CREATE POLICY repo_read ON public.project_repositories FOR SELECT TO taskflow_runtime
  USING (taskflow_org.project_role(project_id) IS NOT NULL);
CREATE POLICY repo_owner ON public.project_repositories FOR ALL TO taskflow_runtime
  USING (taskflow_org.project_role(project_id)='owner') WITH CHECK (taskflow_org.project_role(project_id)='owner');
CREATE POLICY plan_access ON public.project_ticket_plans FOR ALL TO taskflow_runtime
  USING (taskflow_org.project_role(project_id) IS NOT NULL)
  WITH CHECK (taskflow_org.project_role(project_id) IS NOT NULL
    AND EXISTS (SELECT FROM public.organization_work_items w WHERE w.id=ticket AND w.project_id=project_ticket_plans.project_id AND w.kind='ticket')
    AND (sprint IS NULL OR EXISTS (SELECT FROM public.organization_work_items w WHERE w.id=sprint AND w.project_id=project_ticket_plans.project_id AND w.kind='sprint'))
    AND (epic IS NULL OR EXISTS (SELECT FROM public.organization_work_items w WHERE w.id=epic AND w.project_id=project_ticket_plans.project_id AND w.kind='epic')));
