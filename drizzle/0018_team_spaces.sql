CREATE TABLE "team_numbers" (
	"item" uuid PRIMARY KEY NOT NULL,
	"team" uuid NOT NULL,
	"number" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "team_numbers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "team_spaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"prefix" varchar(6) NOT NULL,
	"guests" uuid[] NOT NULL,
	"private" integer NOT NULL,
	"config" jsonb,
	"counter" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "team_prefix_format" CHECK ("team_spaces"."prefix" ~ '^[A-Z]{2,6}$' and "team_spaces"."prefix" <> 'TF' and "team_spaces"."private" in (0,1))
);
--> statement-breakpoint
ALTER TABLE "team_spaces" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_numbers" ADD CONSTRAINT "team_numbers_item_organization_work_items_id_fk" FOREIGN KEY ("item") REFERENCES "public"."organization_work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_numbers" ADD CONSTRAINT "team_numbers_team_team_spaces_id_fk" FOREIGN KEY ("team") REFERENCES "public"."team_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_spaces" ADD CONSTRAINT "team_spaces_id_workspace_teams_id_fk" FOREIGN KEY ("id") REFERENCES "public"."workspace_teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_spaces" ADD CONSTRAINT "team_spaces_id_organization_projects_id_fk" FOREIGN KEY ("id") REFERENCES "public"."organization_projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_spaces" ADD CONSTRAINT "team_spaces_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "team_sequence" ON "team_numbers" USING btree ("team","number");--> statement-breakpoint
CREATE UNIQUE INDEX "team_prefix_unique" ON "team_spaces" USING btree ("org_id","prefix");
--> statement-breakpoint
REVOKE ALL ON public.team_numbers,public.team_spaces FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT SELECT ON public.team_numbers TO taskflow_runtime;
GRANT SELECT, INSERT(id,org_id,prefix,guests,private), UPDATE(guests,private,config) ON public.team_spaces TO taskflow_runtime;
CREATE POLICY team_management ON public.team_spaces FOR ALL TO taskflow_runtime
 USING (taskflow_org.role_for(org_id)='owner')
 WITH CHECK (taskflow_org.role_for(org_id)='owner'
 AND EXISTS(SELECT FROM public.workspace_teams t JOIN public.organization_projects p ON p.id=t.id AND p.org_id=t.org_id
 WHERE t.id=team_spaces.id AND t.org_id=team_spaces.org_id));
CREATE POLICY team_editor ON public.team_spaces FOR SELECT TO taskflow_runtime USING(taskflow_org.project_role(id)='editor');
CREATE POLICY read_number ON public.team_numbers FOR SELECT TO taskflow_runtime USING(taskflow_org.project_role(team) IS NOT NULL);
--> statement-breakpoint
CREATE FUNCTION taskflow_org.team_number() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 UPDATE public.team_spaces SET counter=counter+1 WHERE id=NEW.project_id RETURNING counter INTO n;
 IF FOUND THEN INSERT INTO public.team_numbers VALUES(NEW.id,NEW.project_id,n); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION taskflow_org.team_number() FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
CREATE TRIGGER team_number AFTER INSERT ON public.organization_work_items FOR EACH ROW WHEN (NEW.kind='ticket') EXECUTE FUNCTION taskflow_org.team_number();
--> statement-breakpoint
-- Guest projections never confer project_role, which grants write access.
CREATE FUNCTION taskflow_org.spaces(workspace uuid) RETURNS TABLE(id uuid,name text,prefix text,editor boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT s.id,t.name::text,s.prefix::text,taskflow_org.project_role(s.id) IS NOT NULL
 FROM public.team_spaces s JOIN public.workspace_teams t ON t.id=s.id AND t.org_id=s.org_id
 WHERE s.org_id=workspace AND (taskflow_org.project_role(s.id) IS NOT NULL OR EXISTS(
 SELECT FROM public.organization_members m WHERE m.org_id=workspace AND m.user_id=nullif(current_setting('taskflow.clerk_user_id',true),'')
 AND (s.private=0 OR m.id=ANY(s.guests))))
$$;
CREATE FUNCTION taskflow_org.team_preview(workspace uuid,space uuid) RETURNS TABLE(title text,status text,number integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT w.title::text,coalesce(w.stage::text,w.status::text),n.number FROM taskflow_org.spaces(workspace) s
 JOIN public.organization_work_items w ON w.project_id=s.id JOIN public.team_numbers n ON n.item=w.id
 WHERE s.id=space ORDER BY n.number DESC
$$;
REVOKE ALL ON FUNCTION taskflow_org.spaces(uuid),taskflow_org.team_preview(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION taskflow_org.spaces(uuid),taskflow_org.team_preview(uuid,uuid) TO taskflow_runtime;
--> statement-breakpoint
CREATE POLICY roster_only ON public.organization_project_editors AS RESTRICTIVE FOR INSERT TO taskflow_runtime
WITH CHECK (NOT EXISTS(SELECT FROM public.team_spaces s WHERE s.id=project_id)
 OR EXISTS(SELECT FROM public.workspace_teams t WHERE t.id=project_id AND member_id=ANY(t.members)));
--> statement-breakpoint
-- Remove only departed editors. Deleting a retained editor would clear their assignments.
-- Run as the authenticated owner, including roster edits from older clients.
CREATE FUNCTION taskflow_org.trim_team_editors() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT FROM public.team_spaces WHERE id=NEW.id AND org_id=NEW.org_id) THEN
   DELETE FROM public.organization_project_editors
   WHERE project_id=NEW.id AND NOT (member_id=ANY(NEW.members));
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION taskflow_org.trim_team_editors() FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
CREATE TRIGGER trim_team_editors AFTER UPDATE OF members ON public.workspace_teams
 FOR EACH ROW EXECUTE FUNCTION taskflow_org.trim_team_editors();
