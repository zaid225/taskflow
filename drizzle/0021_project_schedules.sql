CREATE TABLE "project_schedules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"actor" varchar(255) NOT NULL,
	"kind" varchar(8) NOT NULL,
	"title" varchar(140) NOT NULL,
	"interval_days" integer NOT NULL,
	"next_date" date NOT NULL,
	"previous" uuid,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "schedule_interval" CHECK ("project_schedules"."kind" in ('sprint','ticket') and ("project_schedules"."interval_days" in (7,14,28) or ("project_schedules"."interval_days"=1 and "project_schedules"."kind"='ticket')))
);
--> statement-breakpoint
ALTER TABLE "project_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_schedules" ADD CONSTRAINT "project_schedules_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "schedule_due" ON "project_schedules" USING btree ("next_date","id");--> statement-breakpoint
CREATE UNIQUE INDEX "single_cycle_schedule" ON "project_schedules" USING btree ("project_id") WHERE "project_schedules"."kind"='sprint';
--> statement-breakpoint
REVOKE ALL ON public.project_schedules FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT SELECT, INSERT(id,project_id,actor,kind,title,interval_days,next_date),
 UPDATE(next_date,previous,history), DELETE ON public.project_schedules TO taskflow_runtime;
CREATE POLICY owner_schedules ON public.project_schedules FOR ALL TO taskflow_runtime
 USING (actor = current_setting('taskflow.clerk_user_id',true)
   AND EXISTS (SELECT 1 FROM public.organization_projects p WHERE p.id=project_id
     AND taskflow_org.role_for(p.org_id)='owner'))
 WITH CHECK (actor = current_setting('taskflow.clerk_user_id',true)
   AND EXISTS (SELECT 1 FROM public.organization_projects p WHERE p.id=project_id
     AND taskflow_org.role_for(p.org_id)='owner'));
--> statement-breakpoint
-- Only the scheduler needs discovery across organizations. No issue text or write privileges.
CREATE FUNCTION taskflow_org.due_schedules()
RETURNS TABLE(id uuid,project uuid,org uuid,actor varchar,expected text)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
 SELECT s.id,p.id,p.org_id,s.actor,to_char(s.next_date,'YYYY-MM-DD')
 FROM public.project_schedules s
 JOIN public.organization_projects p ON p.id=s.project_id
 JOIN public.organizations o ON o.id=p.org_id AND o.owner_id=s.actor
 WHERE s.next_date <= (now() AT TIME ZONE 'UTC')::date AND p.status <> 'done'
 ORDER BY random() LIMIT 10
$$;
REVOKE ALL ON FUNCTION taskflow_org.due_schedules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION taskflow_org.due_schedules() TO taskflow_runtime;
