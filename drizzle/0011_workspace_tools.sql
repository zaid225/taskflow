CREATE TABLE "inbox_receipts" (
	"actor" varchar(255) NOT NULL,
	"comment_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inbox_receipts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspace_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"title" varchar(120) NOT NULL,
	"body" varchar(8000) NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "valid_document" CHECK (length(trim("workspace_documents"."title")) >= 2 and "workspace_documents"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "workspace_documents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspace_rules" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"config" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "inbox_receipts" ADD CONSTRAINT "inbox_receipts_comment_id_project_issue_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."project_issue_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_documents" ADD CONSTRAINT "workspace_documents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_rules" ADD CONSTRAINT "workspace_rules_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inbox_reader" ON "inbox_receipts" USING btree ("comment_id","actor");--> statement-breakpoint
CREATE INDEX "documents_recent" ON "workspace_documents" USING btree ("org_id","updated_at");
--> statement-breakpoint
REVOKE ALL ON public.workspace_documents, public.workspace_rules, public.inbox_receipts FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT(id,org_id,title,body), UPDATE(title,body,revision,updated_at) ON public.workspace_documents TO taskflow_runtime;
CREATE POLICY workspace_edit ON public.workspace_documents FOR ALL TO taskflow_runtime
USING (taskflow_org.role_for(org_id) IS NOT NULL)
WITH CHECK (taskflow_org.role_for(org_id) IS NOT NULL);

GRANT SELECT, INSERT, UPDATE(config) ON public.workspace_rules TO taskflow_runtime;
CREATE POLICY rules_view ON public.workspace_rules FOR SELECT TO taskflow_runtime
USING (taskflow_org.role_for(org_id) IS NOT NULL);
CREATE POLICY rules_manage ON public.workspace_rules FOR ALL TO taskflow_runtime
USING (taskflow_org.role_for(org_id)='owner')
WITH CHECK (taskflow_org.role_for(org_id)='owner');

GRANT SELECT, INSERT ON public.inbox_receipts TO taskflow_runtime;
CREATE POLICY private_receipt ON public.inbox_receipts FOR ALL TO taskflow_runtime
USING (actor=nullif(current_setting('taskflow.clerk_user_id',true),'')
  AND EXISTS (SELECT FROM public.project_issue_comments c WHERE c.id=comment_id))
WITH CHECK (actor=nullif(current_setting('taskflow.clerk_user_id',true),'')
  AND EXISTS (SELECT FROM public.project_issue_comments c WHERE c.id=comment_id));
