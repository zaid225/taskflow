ALTER TABLE "project_views" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
GRANT UPDATE (name, layout, revision) ON public.project_views TO taskflow_runtime;
CREATE POLICY update_project_views ON public.project_views FOR UPDATE TO taskflow_runtime
USING (taskflow_org.project_role(project_id) = 'owner')
WITH CHECK (taskflow_org.project_role(project_id) = 'owner');
