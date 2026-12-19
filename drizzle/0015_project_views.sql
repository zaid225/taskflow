CREATE TABLE "project_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" varchar(40) NOT NULL,
	"layout" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_views" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_views" ADD CONSTRAINT "project_views_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_view_name" ON "project_views" USING btree ("project_id",lower("name"));--> statement-breakpoint
REVOKE ALL ON public.project_views FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT, DELETE ON public.project_views TO taskflow_runtime;
CREATE POLICY read_project_views ON public.project_views FOR SELECT TO taskflow_runtime
USING (taskflow_org.project_role(project_id) IS NOT NULL);
CREATE POLICY publish_project_views ON public.project_views FOR INSERT TO taskflow_runtime
WITH CHECK (taskflow_org.project_role(project_id)='owner');
CREATE POLICY remove_project_views ON public.project_views FOR DELETE TO taskflow_runtime
USING (taskflow_org.project_role(project_id)='owner');
