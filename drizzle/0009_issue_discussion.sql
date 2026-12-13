CREATE TABLE "project_issue_comments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"item_id" uuid NOT NULL,
	"author" varchar(255) NOT NULL,
	"body" varchar(1500) NOT NULL,
	"parent" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issue_comment_body" CHECK (length(trim("project_issue_comments"."body")) > 0 AND "project_issue_comments"."id" <> "project_issue_comments"."parent")
);
--> statement-breakpoint
ALTER TABLE "project_issue_comments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_issue_comments" ADD CONSTRAINT "project_issue_comments_item_id_organization_work_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."organization_work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "issue_comment_key" ON "project_issue_comments" USING btree ("item_id","id");--> statement-breakpoint
ALTER TABLE "project_issue_comments" ADD CONSTRAINT "issue_reply_parent" FOREIGN KEY ("item_id","parent") REFERENCES "public"."project_issue_comments"("item_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_thread_order" ON "project_issue_comments" USING btree ("item_id","created_at");--> statement-breakpoint
REVOKE ALL ON public.project_issue_comments FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT (id,item_id,body,parent,author) ON public.project_issue_comments TO taskflow_runtime;
CREATE POLICY issue_comments_read ON public.project_issue_comments FOR SELECT TO taskflow_runtime
USING (EXISTS (SELECT FROM public.organization_work_items w WHERE w.id=item_id));
CREATE POLICY issue_comments_create ON public.project_issue_comments FOR INSERT TO taskflow_runtime
WITH CHECK (author=nullif(current_setting('taskflow.clerk_user_id',true),'')
  AND EXISTS (SELECT FROM public.organization_work_items w WHERE w.id=item_id));
