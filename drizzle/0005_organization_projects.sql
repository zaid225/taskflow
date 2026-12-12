CREATE TABLE "organization_projects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"status" "task_status" DEFAULT 'todo' NOT NULL,
	CONSTRAINT "org_project_name" CHECK (length(trim("organization_projects"."name")) >= 2)
);
--> statement-breakpoint
ALTER TABLE "organization_projects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organization_project_editors" (
	"project_id" uuid NOT NULL,
	"member_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_project_editors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organization_work_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" varchar(10) NOT NULL,
	"title" varchar(160) NOT NULL,
	"status" "task_status" DEFAULT 'todo' NOT NULL,
	CONSTRAINT "org_work_kind" CHECK ("organization_work_items"."kind" in ('ticket','sprint','epic')),
	CONSTRAINT "org_work_title" CHECK (length(trim("organization_work_items"."title")) >= 3)
);
--> statement-breakpoint
ALTER TABLE "organization_work_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_projects" ADD CONSTRAINT "organization_projects_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_project_editors" ADD CONSTRAINT "organization_project_editors_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_project_editors" ADD CONSTRAINT "organization_project_editors_member_id_organization_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."organization_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "organization_work_items_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "org_projects_org_idx" ON "organization_projects" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_editor_unique" ON "organization_project_editors" USING btree ("project_id","member_id");--> statement-breakpoint
CREATE INDEX "org_work_project_idx" ON "organization_work_items" USING btree ("project_id");
--> statement-breakpoint
REVOKE ALL ON public.organization_projects, public.organization_project_editors, public.organization_work_items
FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT (id,org_id,name), UPDATE (status) ON public.organization_projects TO taskflow_runtime;
GRANT SELECT, INSERT, DELETE ON public.organization_project_editors TO taskflow_runtime;
GRANT SELECT, INSERT (id,project_id,kind,title), UPDATE (status) ON public.organization_work_items TO taskflow_runtime;

CREATE FUNCTION taskflow_org.project_role(project uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT CASE WHEN taskflow_org.role_for(p.org_id)='owner' THEN 'owner'
    WHEN EXISTS (SELECT FROM public.organization_project_editors e JOIN public.organization_members m
      ON m.id=e.member_id AND m.org_id=p.org_id WHERE e.project_id=p.id AND m.user_id=current_setting('taskflow.clerk_user_id',true)) THEN 'editor' END
  FROM public.organization_projects p WHERE p.id=project
$$;
REVOKE ALL ON FUNCTION taskflow_org.project_role(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION taskflow_org.project_role(uuid) TO taskflow_runtime;
CREATE POLICY project_owner ON public.organization_projects FOR ALL TO taskflow_runtime
USING (taskflow_org.role_for(org_id)='owner') WITH CHECK (taskflow_org.role_for(org_id)='owner');
CREATE POLICY project_shared ON public.organization_projects FOR SELECT TO taskflow_runtime USING (taskflow_org.project_role(id) IS NOT NULL);
CREATE POLICY project_editor_grants ON public.organization_project_editors FOR ALL TO taskflow_runtime
USING (taskflow_org.project_role(project_id)='owner')
WITH CHECK (taskflow_org.project_role(project_id)='owner' AND EXISTS
  (SELECT FROM public.organization_projects p JOIN public.organization_members m ON m.org_id=p.org_id
   WHERE p.id=project_id AND m.id=member_id));
CREATE POLICY project_work_access ON public.organization_work_items FOR ALL TO taskflow_runtime
USING (taskflow_org.project_role(project_id) IS NOT NULL) WITH CHECK (taskflow_org.project_role(project_id) IS NOT NULL);

-- The default project ID equals its organization ID, so provisioning can be retried.
CREATE FUNCTION taskflow_org.default_project() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  INSERT INTO public.organization_projects(id,org_id,name) VALUES(NEW.id,NEW.id,'General');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION taskflow_org.default_project() FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
CREATE TRIGGER default_project AFTER INSERT ON public.organizations FOR EACH ROW EXECUTE FUNCTION taskflow_org.default_project();
INSERT INTO public.organization_projects(id,org_id,name) SELECT id,id,'General' FROM public.organizations;
