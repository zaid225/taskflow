CREATE TABLE "workspace_document_history" (
	"document" uuid NOT NULL,
	"revision" integer NOT NULL,
	"title" varchar(120) NOT NULL,
	"body" text NOT NULL,
	"saved_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace_document_history" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"content" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_document_history" ADD CONSTRAINT "workspace_document_history_document_workspace_documents_id_fk" FOREIGN KEY ("document") REFERENCES "public"."workspace_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_records" ADD CONSTRAINT "project_records_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "doc_revision_unique" ON "workspace_document_history" USING btree ("document","revision");--> statement-breakpoint
CREATE INDEX "project_records_order" ON "project_records" USING btree ("project_id","updated_at");--> statement-breakpoint
REVOKE ALL ON public.project_records,public.workspace_document_history FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT SELECT,INSERT,UPDATE(content,revision,updated_at) ON public.project_records TO taskflow_runtime;
CREATE POLICY edit_project_records ON public.project_records FOR ALL TO taskflow_runtime
USING (taskflow_org.project_role(project_id) IS NOT NULL)
WITH CHECK (taskflow_org.project_role(project_id) IS NOT NULL);
GRANT SELECT ON public.workspace_document_history TO taskflow_runtime;
CREATE POLICY read_doc_history ON public.workspace_document_history FOR SELECT TO taskflow_runtime
USING (EXISTS (SELECT 1 FROM public.workspace_documents d WHERE d.id=document));
--> statement-breakpoint
CREATE FUNCTION taskflow_org.capture_document_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  INSERT INTO public.workspace_document_history(document,revision,title,body,saved_at)
    VALUES(OLD.id,OLD.revision,OLD.title,OLD.body,OLD.updated_at);
  DELETE FROM public.workspace_document_history WHERE document=OLD.id AND revision<=OLD.revision-20;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION taskflow_org.capture_document_revision() FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
CREATE TRIGGER capture_document_revision AFTER UPDATE ON public.workspace_documents
FOR EACH ROW EXECUTE FUNCTION taskflow_org.capture_document_revision();
