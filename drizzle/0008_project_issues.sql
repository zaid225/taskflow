ALTER TABLE "organization_work_items" ADD COLUMN "description" varchar(2000) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "priority" "task_priority" DEFAULT 'medium' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "assignee" varchar(36);--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "points" integer;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "labels" varchar(32)[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "work_dates" CHECK ("organization_work_items"."start_date" <= "organization_work_items"."due_date");--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "work_points" CHECK ("organization_work_items"."points" BETWEEN 0 AND 100);--> statement-breakpoint
ALTER TABLE "organization_work_items" ADD CONSTRAINT "work_labels" CHECK (cardinality("organization_work_items"."labels") <= 8);
--> statement-breakpoint
GRANT UPDATE(title, description, priority, assignee, start_date, due_date, points, labels, revision)
  ON public.organization_work_items TO taskflow_runtime;
CREATE POLICY project_roster ON public.organization_project_editors FOR SELECT TO taskflow_runtime
  USING (taskflow_org.project_role(project_id) IS NOT NULL);
CREATE POLICY valid_work_assignee ON public.organization_work_items AS RESTRICTIVE FOR UPDATE TO taskflow_runtime
  WITH CHECK (assignee IS NULL OR assignee = 'owner' OR EXISTS (
    SELECT FROM public.organization_project_editors e
    WHERE e.project_id = organization_work_items.project_id AND e.member_id::text = assignee
  ));
--> statement-breakpoint
CREATE FUNCTION taskflow_org.clear_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.organization_work_items SET assignee = NULL, revision = revision + 1
    WHERE project_id = OLD.project_id AND assignee = OLD.member_id::text;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION taskflow_org.clear_assignment() FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
CREATE TRIGGER clear_project_assignment AFTER DELETE ON public.organization_project_editors
  FOR EACH ROW EXECUTE FUNCTION taskflow_org.clear_assignment();
