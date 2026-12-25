CREATE TABLE "github_issue_deliveries" (
	"delivery_id" uuid PRIMARY KEY NOT NULL,
	"digest" varchar(64) NOT NULL,
	"installation_id" bigint NOT NULL,
	"repository_id" bigint NOT NULL,
	"issue_number" integer NOT NULL,
	"action" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_issue_deliveries_action" CHECK ("github_issue_deliveries"."action" in ('closed', 'reopened')),
	CONSTRAINT "github_issue_deliveries_ids" CHECK ("github_issue_deliveries"."installation_id" > 0 and "github_issue_deliveries"."repository_id" > 0 and "github_issue_deliveries"."issue_number" > 0)
);
--> statement-breakpoint
ALTER TABLE "github_issue_deliveries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "github_issue_deliveries_digest" ON "github_issue_deliveries" USING btree ("digest");--> statement-breakpoint
CREATE INDEX "github_issue_deliveries_received" ON "github_issue_deliveries" USING btree ("received_at","delivery_id");
--> statement-breakpoint
REVOKE ALL ON public.github_issue_deliveries FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
CREATE FUNCTION public.enqueue_github_issue_delivery(
  p_delivery_id uuid, p_digest text, p_installation_id bigint, p_repository_id bigint,
  p_issue_number integer, p_action text
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO public.github_issue_deliveries (delivery_id, digest, installation_id, repository_id, issue_number, action)
    VALUES (p_delivery_id, p_digest, p_installation_id, p_repository_id, p_issue_number, p_action)
    ON CONFLICT DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.enqueue_github_issue_delivery(uuid,text,bigint,bigint,integer,text)
  FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT EXECUTE ON FUNCTION public.enqueue_github_issue_delivery(uuid,text,bigint,bigint,integer,text) TO taskflow_runtime;
