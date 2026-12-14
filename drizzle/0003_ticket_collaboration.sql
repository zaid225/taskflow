CREATE TABLE "ticket_project_members" (
	"project_id" uuid NOT NULL,
	"owner_id" varchar(255) NOT NULL,
	"member_id" varchar(255) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_project_members" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "project_tickets" (
	"ticket_id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_id" varchar(255) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_tickets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "ticket_projects" (
	"source_id" uuid PRIMARY KEY NOT NULL,
	"owner_id" varchar(255) NOT NULL,
	"name" varchar(160) NOT NULL,
	CONSTRAINT "ticket_projects_name_length" CHECK (length(trim("ticket_projects"."name")) >= 3)
);
--> statement-breakpoint
ALTER TABLE "ticket_projects" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "ticket_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_id" uuid NOT NULL,
	"author_id" varchar(255) NOT NULL,
	"parent_id" uuid,
	"body" varchar(4000) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"linked_task_id" uuid,
	CONSTRAINT "ticket_comment_body_length" CHECK (length(trim("ticket_comments"."body")) > 0),
	CONSTRAINT "ticket_comment_root_resolution" CHECK ("ticket_comments"."parent_id" is null or ("ticket_comments"."resolved_at" is null and "ticket_comments"."id" <> "ticket_comments"."parent_id"))
);
--> statement-breakpoint
ALTER TABLE "ticket_comments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_members_project_user_idx" ON "ticket_project_members" USING btree ("project_id","member_id");
--> statement-breakpoint
CREATE INDEX "project_tickets_project_idx" ON "project_tickets" USING btree ("project_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_projects_source_owner_idx" ON "ticket_projects" USING btree ("source_id","owner_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_comments_id_ticket_idx" ON "ticket_comments" USING btree ("id","ticket_id");
--> statement-breakpoint
CREATE INDEX "ticket_comments_ticket_time_idx" ON "ticket_comments" USING btree ("ticket_id","created_at","id");
--> statement-breakpoint
ALTER TABLE "ticket_project_members" ADD CONSTRAINT "ticket_project_members_project_id_owner_id_ticket_projects_source_id_owner_id_fk" FOREIGN KEY ("project_id","owner_id") REFERENCES "public"."ticket_projects"("source_id","owner_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_tickets" ADD CONSTRAINT "project_tickets_project_id_owner_id_ticket_projects_source_id_owner_id_fk" FOREIGN KEY ("project_id","owner_id") REFERENCES "public"."ticket_projects"("source_id","owner_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_tickets" ADD CONSTRAINT "project_tickets_ticket_id_owner_id_tasks_id_user_id_fk" FOREIGN KEY ("ticket_id","owner_id") REFERENCES "public"."tasks"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ticket_projects" ADD CONSTRAINT "ticket_projects_source_id_owner_id_tasks_id_user_id_fk" FOREIGN KEY ("source_id","owner_id") REFERENCES "public"."tasks"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_ticket_id_tasks_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_linked_task_id_tasks_id_fk" FOREIGN KEY ("linked_task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_parent_id_ticket_id_ticket_comments_id_ticket_id_fk" FOREIGN KEY ("parent_id","ticket_id") REFERENCES "public"."ticket_comments"("id","ticket_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
REVOKE ALL ON public.ticket_projects, public.ticket_project_members, public.project_tickets, public.ticket_comments
  FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT ON public.ticket_projects, public.project_tickets, public.ticket_project_members, public.ticket_comments TO taskflow_runtime;
GRANT INSERT (source_id, owner_id, name) ON public.ticket_projects TO taskflow_runtime;
GRANT INSERT (project_id, owner_id, member_id), DELETE ON public.ticket_project_members TO taskflow_runtime;
GRANT INSERT (ticket_id, project_id, owner_id) ON public.project_tickets TO taskflow_runtime;
GRANT INSERT (id,ticket_id,author_id,parent_id,body), UPDATE (resolved_at,linked_task_id) ON public.ticket_comments TO taskflow_runtime;

CREATE POLICY members_owner ON public.ticket_project_members FOR ALL TO taskflow_runtime
  USING (owner_id = current_setting('taskflow.clerk_user_id',true)) WITH CHECK (owner_id = current_setting('taskflow.clerk_user_id',true));
CREATE POLICY members_self ON public.ticket_project_members FOR SELECT TO taskflow_runtime
  USING (member_id = current_setting('taskflow.clerk_user_id',true));
CREATE POLICY projects_owner ON public.ticket_projects FOR ALL TO taskflow_runtime
  USING (owner_id = current_setting('taskflow.clerk_user_id',true)) WITH CHECK (owner_id = current_setting('taskflow.clerk_user_id',true));
CREATE POLICY projects_member ON public.ticket_projects FOR SELECT TO taskflow_runtime
  USING (EXISTS (SELECT FROM public.ticket_project_members m WHERE m.project_id = source_id AND m.member_id = current_setting('taskflow.clerk_user_id',true)));
CREATE POLICY tickets_owner ON public.project_tickets FOR ALL TO taskflow_runtime
  USING (owner_id = current_setting('taskflow.clerk_user_id',true)) WITH CHECK (owner_id = current_setting('taskflow.clerk_user_id',true));
CREATE POLICY tickets_member ON public.project_tickets FOR SELECT TO taskflow_runtime
  USING (EXISTS (SELECT FROM public.ticket_project_members m WHERE m.project_id = project_tickets.project_id AND m.member_id = current_setting('taskflow.clerk_user_id',true)));
CREATE POLICY tasks_discussion_read ON public.tasks FOR SELECT TO taskflow_runtime
  USING (EXISTS (SELECT FROM public.project_tickets pt WHERE pt.ticket_id = tasks.id));
CREATE POLICY comments_read ON public.ticket_comments FOR SELECT TO taskflow_runtime
  USING (EXISTS (SELECT FROM public.tasks t WHERE t.id = ticket_id));
CREATE POLICY comments_post ON public.ticket_comments FOR INSERT TO taskflow_runtime
  WITH CHECK (author_id = current_setting('taskflow.clerk_user_id', true) AND EXISTS (SELECT FROM public.tasks t WHERE t.id = ticket_id));
CREATE POLICY comments_moderate ON public.ticket_comments FOR UPDATE TO taskflow_runtime
  USING (EXISTS (SELECT FROM public.tasks t WHERE t.id = ticket_id AND t.user_id = current_setting('taskflow.clerk_user_id',true)))
  WITH CHECK (EXISTS (SELECT FROM public.tasks t WHERE t.id = ticket_id AND t.user_id = current_setting('taskflow.clerk_user_id',true)));

CREATE FUNCTION public.taskflow_check_reply() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.ticket_comments p WHERE p.id = NEW.parent_id AND p.ticket_id = NEW.ticket_id AND p.parent_id IS NULL AND p.resolved_at IS NULL
  ) THEN RAISE EXCEPTION 'Reply requires an open thread' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER taskflow_check_reply BEFORE INSERT ON public.ticket_comments FOR EACH ROW EXECUTE FUNCTION public.taskflow_check_reply();
REVOKE ALL ON FUNCTION public.taskflow_check_reply() FROM PUBLIC, anon, authenticated, service_role;
