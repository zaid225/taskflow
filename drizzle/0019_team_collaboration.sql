CREATE TABLE "issue_projects" (
	"issue" uuid PRIMARY KEY NOT NULL,
	"project" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_projects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "team_managers" (
	"team" uuid NOT NULL,
	"member" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "team_managers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "issue_projects" ADD CONSTRAINT "issue_projects_issue_team_numbers_item_fk" FOREIGN KEY ("issue") REFERENCES "public"."team_numbers"("item") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_projects" ADD CONSTRAINT "issue_projects_project_organization_projects_id_fk" FOREIGN KEY ("project") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_managers" ADD CONSTRAINT "team_managers_team_team_spaces_id_fk" FOREIGN KEY ("team") REFERENCES "public"."team_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_managers" ADD CONSTRAINT "team_managers_team_member_organization_project_editors_project_id_member_id_fk" FOREIGN KEY ("team","member") REFERENCES "public"."organization_project_editors"("project_id","member_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "linked_project_idx" ON "issue_projects" USING btree ("project");--> statement-breakpoint
CREATE UNIQUE INDEX "team_manager_unique" ON "team_managers" USING btree ("team","member");
--> statement-breakpoint
REVOKE ALL ON public.team_managers,public.issue_projects FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT SELECT,INSERT,DELETE ON public.team_managers,public.issue_projects TO taskflow_runtime;

CREATE POLICY manage_delegation ON public.team_managers FOR ALL TO taskflow_runtime
 USING (taskflow_org.project_role(team)='owner')
 WITH CHECK (taskflow_org.project_role(team)='owner');
CREATE POLICY own_delegation ON public.team_managers FOR SELECT TO taskflow_runtime
 USING (taskflow_org.project_role(team)='editor' AND EXISTS (
 SELECT FROM public.organization_members m WHERE m.id=team_managers.member
 AND m.user_id=nullif(current_setting('taskflow.clerk_user_id',true),'')));

-- Delegates can only update workflow config, never privacy or guests.
CREATE FUNCTION taskflow_org.save_team_rules(target uuid, value jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE public.team_spaces s SET config=value WHERE s.id=target
 AND taskflow_org.project_role(target)='editor' AND EXISTS (
 SELECT FROM public.team_managers tm JOIN public.organization_members m ON m.id=tm.member
 WHERE tm.team=target AND m.org_id=s.org_id AND m.user_id=nullif(current_setting('taskflow.clerk_user_id',true),''));
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION taskflow_org.save_team_rules(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION taskflow_org.save_team_rules(uuid,jsonb) TO taskflow_runtime;
--> statement-breakpoint
CREATE POLICY read_contribution ON public.issue_projects FOR SELECT TO taskflow_runtime
 USING (taskflow_org.project_role(project) IS NOT NULL AND EXISTS (
 SELECT FROM public.team_numbers n WHERE n.item=issue_projects.issue));
CREATE POLICY assign_contribution ON public.issue_projects FOR INSERT TO taskflow_runtime
 WITH CHECK (taskflow_org.project_role(project)='owner'
 AND NOT EXISTS(SELECT FROM public.team_spaces s WHERE s.id=project)
 AND EXISTS (
 SELECT FROM public.team_numbers n JOIN public.team_spaces t ON t.id=n.team
 JOIN public.organization_projects p ON p.org_id=t.org_id
 WHERE n.item=issue_projects.issue AND p.id=issue_projects.project AND taskflow_org.project_role(t.id)='owner'));
CREATE POLICY remove_contribution ON public.issue_projects FOR DELETE TO taskflow_runtime
 USING (taskflow_org.project_role(project)='owner' AND EXISTS (
 SELECT FROM public.team_numbers n WHERE n.item=issue_projects.issue AND taskflow_org.project_role(n.team)='owner'));
