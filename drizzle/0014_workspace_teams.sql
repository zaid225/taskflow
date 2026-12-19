CREATE TABLE "issue_counters" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"last_number" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_counters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "issue_references" (
	"item" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"creator" varchar(255)
);
--> statement-breakpoint
ALTER TABLE "issue_references" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspace_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" varchar(64) NOT NULL,
	"members" uuid[] NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace_teams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "issue_counters" ADD CONSTRAINT "issue_counters_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_references" ADD CONSTRAINT "issue_references_item_organization_work_items_id_fk" FOREIGN KEY ("item") REFERENCES "public"."organization_work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_references" ADD CONSTRAINT "issue_references_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_teams" ADD CONSTRAINT "workspace_teams_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "org_issue_number" ON "issue_references" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "team_name_unique" ON "workspace_teams" USING btree ("org_id",lower("name"));--> statement-breakpoint
REVOKE ALL ON public.workspace_teams, public.issue_counters, public.issue_references
FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT, DELETE, UPDATE(name,members,revision) ON public.workspace_teams TO taskflow_runtime;
CREATE POLICY manage_teams ON public.workspace_teams FOR ALL TO taskflow_runtime
USING (taskflow_org.role_for(org_id)='owner') WITH CHECK (taskflow_org.role_for(org_id)='owner');
GRANT SELECT ON public.issue_references TO taskflow_runtime;
CREATE POLICY visible_issue_reference ON public.issue_references FOR SELECT TO taskflow_runtime
USING (EXISTS (SELECT 1 FROM public.organization_work_items w JOIN public.organization_projects p ON w.project_id=p.id
 WHERE w.id=issue_references.item AND p.org_id=issue_references.org_id));
--> statement-breakpoint
-- Run in Drizzle's transaction. Historical authors and creation order are unknown.
LOCK TABLE public.organization_work_items IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO public.issue_references(item,org_id,number)
SELECT w.id,p.org_id,row_number() OVER (PARTITION BY p.org_id ORDER BY w.id)
FROM public.organization_work_items w JOIN public.organization_projects p ON p.id=w.project_id WHERE w.kind='ticket';
INSERT INTO public.issue_counters(org_id,last_number)
SELECT org_id,max(number) FROM public.issue_references GROUP BY org_id;
--> statement-breakpoint
CREATE FUNCTION taskflow_org.number_ticket() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE workspace uuid; allocated integer;
BEGIN
  SELECT org_id INTO STRICT workspace FROM public.organization_projects WHERE id=NEW.project_id;
  INSERT INTO public.issue_counters AS counters(org_id,last_number) VALUES(workspace,1)
  ON CONFLICT(org_id) DO UPDATE SET last_number=counters.last_number+1 RETURNING last_number INTO allocated;
  INSERT INTO public.issue_references(item,org_id,number,creator)
  VALUES(NEW.id,workspace,allocated,nullif(current_setting('taskflow.clerk_user_id',true),''));
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION taskflow_org.number_ticket() FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
CREATE TRIGGER number_ticket AFTER INSERT ON public.organization_work_items
FOR EACH ROW WHEN (NEW.kind='ticket') EXECUTE FUNCTION taskflow_org.number_ticket();
