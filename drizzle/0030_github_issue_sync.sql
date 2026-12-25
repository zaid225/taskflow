CREATE TABLE "github_project_bindings" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" varchar(255) NOT NULL,
	"installation_id" bigint NOT NULL,
	"repository_id" bigint NOT NULL,
	"repository" varchar(140) NOT NULL,
	"enabled_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_project_bindings_ids" CHECK ("github_project_bindings"."installation_id">0 and "github_project_bindings"."repository_id">0)
);
--> statement-breakpoint
ALTER TABLE "github_project_bindings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_issue_deliveries" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "github_issue_deliveries" ADD COLUMN "lease" uuid;--> statement-breakpoint
ALTER TABLE "github_issue_deliveries" ADD COLUMN "available_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "github_issue_deliveries" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "github_issue_deliveries" ADD COLUMN "closed_ticket" uuid;--> statement-breakpoint
ALTER TABLE "github_issue_deliveries" ADD COLUMN "closed_revision" integer;--> statement-breakpoint
ALTER TABLE "github_issue_deliveries" ADD COLUMN "binding_id" uuid;--> statement-breakpoint
ALTER TABLE "github_project_bindings" ADD CONSTRAINT "github_project_bindings_project_id_organization_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."organization_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "github_project_bindings_repository" ON "github_project_bindings" USING btree ("installation_id","repository_id");--> statement-breakpoint
CREATE INDEX "github_issue_deliveries_pending" ON "github_issue_deliveries" USING btree ("available_at","delivery_id") WHERE "github_issue_deliveries"."outcome" is null;--> statement-breakpoint
CREATE INDEX "github_issue_deliveries_closed" ON "github_issue_deliveries" USING btree ("binding_id","closed_ticket","closed_revision") WHERE "github_issue_deliveries"."closed_ticket" is not null;--> statement-breakpoint
REVOKE ALL ON public.github_project_bindings FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT, DELETE ON public.github_project_bindings TO taskflow_runtime;
CREATE POLICY github_project_binding_owner ON public.github_project_bindings TO taskflow_runtime
USING (taskflow_org.project_role(project_id)='owner')
WITH CHECK (owner_id=nullif(current_setting('taskflow.clerk_user_id',true),'') AND taskflow_org.project_role(project_id)='owner');
--> statement-breakpoint
CREATE FUNCTION public.claim_github_issue_deliveries() RETURNS TABLE(
  delivery_id uuid, lease uuid, installation_id text, repository_id text, issue_number integer,
  binding_id uuid, project_id uuid, repository text, org_id uuid, owner_id text
)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH expired AS (
    SELECT d.delivery_id FROM public.github_issue_deliveries d
    WHERE d.outcome IS NULL AND d.attempts>=4 AND d.available_at<=now()
    ORDER BY d.available_at LIMIT 100 FOR UPDATE SKIP LOCKED
  ), fail_expired AS (
    UPDATE public.github_issue_deliveries d SET outcome='failed',lease=NULL
    WHERE d.delivery_id IN (SELECT e.delivery_id FROM expired e)
  ), prunable AS (
    SELECT d.delivery_id FROM public.github_issue_deliveries d
    WHERE d.outcome IS NOT NULL AND d.received_at < now()-interval '30 days'
    ORDER BY d.received_at LIMIT 100 FOR UPDATE SKIP LOCKED
  ), prune AS (
    DELETE FROM public.github_issue_deliveries d WHERE d.delivery_id IN (SELECT p.delivery_id FROM prunable p)
  ), due AS (
    SELECT d.delivery_id FROM public.github_issue_deliveries d
    WHERE d.outcome IS NULL AND d.attempts<4 AND d.available_at<=now()
      AND NOT EXISTS (
        SELECT FROM public.github_issue_deliveries earlier
        WHERE earlier.outcome IS NULL AND earlier.installation_id=d.installation_id
          AND earlier.repository_id=d.repository_id AND earlier.issue_number=d.issue_number
          AND (earlier.received_at,earlier.delivery_id)<(d.received_at,d.delivery_id)
      )
    ORDER BY d.available_at,d.delivery_id LIMIT 5 FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.github_issue_deliveries d
    SET lease=gen_random_uuid(),attempts=d.attempts+1,available_at=now()+interval '4 minutes'
    WHERE d.delivery_id IN (SELECT q.delivery_id FROM due q)
    RETURNING d.*
  )
  SELECT d.delivery_id,d.lease,d.installation_id::text,d.repository_id::text,d.issue_number,
    b.id,b.project_id,b.repository::text,p.org_id,o.owner_id::text
  FROM claimed d
  LEFT JOIN public.github_project_bindings b ON b.installation_id=d.installation_id
    AND b.repository_id=d.repository_id AND b.enabled_at<=d.received_at
  LEFT JOIN public.organization_projects p ON p.id=b.project_id
  LEFT JOIN public.organizations o ON o.id=p.org_id AND o.owner_id=b.owner_id;
$$;
--> statement-breakpoint
CREATE FUNCTION public.lock_github_issue_delivery(p_delivery uuid,p_lease uuid,p_binding uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce((
    SELECT true FROM public.github_issue_deliveries d
    JOIN public.github_project_bindings b ON b.installation_id=d.installation_id
      AND b.repository_id=d.repository_id AND b.enabled_at<=d.received_at
    JOIN public.organization_projects p ON p.id=b.project_id
    JOIN public.organizations o ON o.id=p.org_id AND o.owner_id=b.owner_id
    WHERE d.delivery_id=p_delivery AND d.lease=p_lease AND d.outcome IS NULL AND b.id=p_binding
      AND o.owner_id=nullif(current_setting('taskflow.clerk_user_id',true),'')
    FOR UPDATE OF d,b FOR SHARE OF o
  ),false);
$$;
--> statement-breakpoint
CREATE FUNCTION public.github_issue_was_auto_closed(p_binding uuid,p_ticket uuid,p_revision integer) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT FROM public.github_issue_deliveries d JOIN public.github_project_bindings b ON b.id=d.binding_id
    WHERE b.id=p_binding AND b.owner_id=nullif(current_setting('taskflow.clerk_user_id',true),'')
      AND d.closed_ticket=p_ticket AND d.closed_revision=p_revision AND d.outcome='applied'
  );
$$;
--> statement-breakpoint
CREATE FUNCTION public.finish_github_issue_delivery(
  p_delivery uuid,p_lease uuid,p_outcome text,p_binding uuid,p_ticket uuid,p_revision integer
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE public.github_issue_deliveries d
  SET lease=NULL, available_at=now()+make_interval(mins=>d.attempts*5),
    outcome=CASE WHEN p_outcome='retry' THEN CASE WHEN d.attempts>=4 THEN 'failed' END ELSE p_outcome END,
    binding_id=p_binding,closed_ticket=p_ticket,closed_revision=p_revision
  WHERE d.delivery_id=p_delivery AND d.lease=p_lease AND d.outcome IS NULL
    AND p_outcome IN ('retry','ignored','applied','conflict');
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.claim_github_issue_deliveries(),
  public.lock_github_issue_delivery(uuid,uuid,uuid),public.github_issue_was_auto_closed(uuid,uuid,integer),
  public.finish_github_issue_delivery(uuid,uuid,text,uuid,uuid,integer)
  FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT EXECUTE ON FUNCTION public.claim_github_issue_deliveries(),
  public.lock_github_issue_delivery(uuid,uuid,uuid),public.github_issue_was_auto_closed(uuid,uuid,integer),
  public.finish_github_issue_delivery(uuid,uuid,text,uuid,uuid,integer) TO taskflow_runtime;
--> statement-breakpoint
CREATE FUNCTION public.recent_github_issue_activity(p_project uuid) RETURNS TABLE(
  delivery_id uuid, issue_number integer, action text, state text, received_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT d.delivery_id,d.issue_number,d.action,
    CASE
      WHEN d.outcome IS NOT NULL THEN d.outcome
      WHEN d.lease IS NOT NULL AND d.available_at>now() THEN 'processing'
      WHEN d.attempts>0 THEN 'retrying'
      ELSE 'queued'
    END,d.received_at
  FROM public.github_project_bindings b
  JOIN public.github_issue_deliveries d ON d.installation_id=b.installation_id
    AND d.repository_id=b.repository_id AND d.received_at>=b.enabled_at
  WHERE b.project_id=p_project
    AND b.owner_id=nullif(current_setting('taskflow.clerk_user_id',true),'')
    AND taskflow_org.project_role(p_project)='owner'
  ORDER BY d.received_at DESC,d.delivery_id DESC LIMIT 10;
$$;
REVOKE ALL ON FUNCTION public.recent_github_issue_activity(uuid) FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT EXECUTE ON FUNCTION public.recent_github_issue_activity(uuid) TO taskflow_runtime;
--> statement-breakpoint
CREATE FUNCTION public.unlink_inactive_github_installation(p_installation bigint,p_cutoff timestamptz) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  DELETE FROM public.github_project_bindings b
  WHERE b.installation_id=p_installation AND b.enabled_at<=p_cutoff;
$$;
REVOKE ALL ON FUNCTION public.unlink_inactive_github_installation(bigint,timestamptz)
  FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT EXECUTE ON FUNCTION public.unlink_inactive_github_installation(bigint,timestamptz) TO taskflow_runtime;
--> statement-breakpoint
CREATE FUNCTION public.github_removed_repository_candidates(p_installation bigint,p_repositories bigint[])
RETURNS TABLE(id uuid,repository text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT b.id,b.repository::text FROM public.github_project_bindings b
  WHERE b.installation_id=p_installation AND b.repository_id=ANY(p_repositories)
  LIMIT 21;
$$;
CREATE FUNCTION public.unlink_removed_github_repositories(p_installation bigint,p_bindings uuid[]) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  DELETE FROM public.github_project_bindings b
  WHERE b.installation_id=p_installation AND b.id=ANY(p_bindings);
$$;
REVOKE ALL ON FUNCTION public.github_removed_repository_candidates(bigint,bigint[]),
  public.unlink_removed_github_repositories(bigint,uuid[]) FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT EXECUTE ON FUNCTION public.github_removed_repository_candidates(bigint,bigint[]),
  public.unlink_removed_github_repositories(bigint,uuid[]) TO taskflow_runtime;
