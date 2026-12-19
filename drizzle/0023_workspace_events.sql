CREATE TABLE public.workspace_audit (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor varchar(255), resource text NOT NULL, operation text NOT NULL,
  target uuid, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX workspace_audit_page ON public.workspace_audit(org_id,seq DESC);
ALTER TABLE public.workspace_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_audit FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT ON public.workspace_audit TO taskflow_runtime;
CREATE POLICY audit_owner ON public.workspace_audit FOR SELECT TO taskflow_runtime USING (
  EXISTS (SELECT 1 FROM public.organizations o WHERE o.id=org_id
    AND o.owner_id=nullif(current_setting('taskflow.clerk_user_id',true),''))
);
--> statement-breakpoint
CREATE FUNCTION public.log_workspace_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  item jsonb;
  workspace uuid;
BEGIN
  IF TG_OP='DELETE' THEN item:=to_jsonb(OLD); ELSE item:=to_jsonb(NEW); END IF;
  IF TG_TABLE_NAME='organizations' THEN workspace:=(item->>'id')::uuid;
  ELSIF item ? 'org_id' THEN workspace:=(item->>'org_id')::uuid;
  ELSE
    SELECT org_id INTO workspace FROM public.organization_projects
      WHERE id=coalesce(item->>'project_id',item->>'team')::uuid;
  END IF;
  IF EXISTS (SELECT FROM public.organizations WHERE id=workspace) THEN
    INSERT INTO public.workspace_audit(org_id,actor,resource,operation,target)
      VALUES(workspace,nullif(current_setting('taskflow.clerk_user_id',true),''),
        TG_TABLE_NAME,
        CASE WHEN TG_TABLE_NAME='organization_work_items' AND TG_OP='UPDATE'
          AND (item->'triage_accepted' IS DISTINCT FROM to_jsonb(OLD)->'triage_accepted'
            OR item->'snoozed_until' IS DISTINCT FROM to_jsonb(OLD)->'snoozed_until')
          THEN CASE WHEN item->>'triage_accepted'='true' THEN 'ACCEPT'
            WHEN item->>'snoozed_until' IS NOT NULL THEN 'SNOOZE' ELSE 'RESTORE' END
          ELSE TG_OP END,coalesce(item->>'id',item->>'project_id',item->>'team')::uuid);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.log_workspace_change() FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['organizations','organization_members','organization_invitations',
    'organization_projects','organization_project_editors','organization_work_items','workspace_documents',
    'workspace_rules','workspace_teams','team_spaces','team_managers','organization_billing','project_repositories']
  LOOP
    EXECUTE format('CREATE TRIGGER workspace_change AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.log_workspace_change()',relation);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE TABLE public.billing_receipts (
  mode text NOT NULL, digest text NOT NULL, org_id uuid NOT NULL REFERENCES public.organizations(id),
  state text NOT NULL, paid_count integer NOT NULL, paid_until bigint,
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(mode,digest)
);
ALTER TABLE public.billing_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_receipts FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
CREATE FUNCTION public.record_subscription_check(p_mode text,p_subscription text,p_digest text,
  p_status text,p_paid integer,p_end bigint) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH recorded AS (
    INSERT INTO public.billing_receipts(mode,digest,org_id,state,paid_count,paid_until)
      SELECT p_mode,p_digest,org_id,p_status,p_paid,p_end FROM public.organization_billing
      WHERE mode=p_mode AND subscription=p_subscription
      ON CONFLICT DO NOTHING RETURNING org_id
  )
  INSERT INTO public.workspace_audit(org_id,resource,operation)
    SELECT org_id,'subscription',p_status FROM recorded
$$;
REVOKE ALL ON FUNCTION public.record_subscription_check(text,text,text,text,integer,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_subscription_check(text,text,text,text,integer,bigint) TO taskflow_runtime;
