CREATE TABLE "organization_invitations" (
	"digest" varchar(64) PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"email" varchar(320) NOT NULL,
	"issued_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_by" uuid
);
--> statement-breakpoint
ALTER TABLE "organization_invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organization_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" varchar(255) NOT NULL,
	"joined_via" varchar(320) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"owner_id" varchar(255) NOT NULL,
	CONSTRAINT "organization_name_length" CHECK (length(trim("organizations"."name")) >= 2)
);
--> statement-breakpoint
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_accepted_by_organization_members_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."organization_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "org_invites_org_email" ON "organization_invitations" USING btree ("org_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "org_members_unique" ON "organization_members" USING btree ("org_id","user_id");
--> statement-breakpoint
CREATE SCHEMA taskflow_org;
REVOKE ALL ON SCHEMA taskflow_org FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA taskflow_org TO taskflow_runtime;
REVOKE ALL ON public.organizations, public.organization_members, public.organization_invitations FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;

CREATE FUNCTION taskflow_org.role_for(target uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT CASE WHEN o.owner_id=current_setting('taskflow.clerk_user_id',true) THEN 'owner'
    WHEN EXISTS (SELECT FROM public.organization_members m WHERE m.org_id=o.id AND m.user_id=current_setting('taskflow.clerk_user_id',true)) THEN 'member' END
    FROM public.organizations o WHERE o.id=target
$$;
CREATE POLICY org_read ON public.organizations FOR SELECT TO taskflow_runtime USING (taskflow_org.role_for(id) IS NOT NULL);
CREATE POLICY org_create ON public.organizations FOR INSERT TO taskflow_runtime WITH CHECK (owner_id=nullif(current_setting('taskflow.clerk_user_id',true),''));
CREATE POLICY org_people ON public.organization_members FOR SELECT TO taskflow_runtime USING (taskflow_org.role_for(org_id) IS NOT NULL);
CREATE POLICY org_remove ON public.organization_members FOR DELETE TO taskflow_runtime USING (taskflow_org.role_for(org_id)='owner');
CREATE POLICY org_invites ON public.organization_invitations FOR ALL TO taskflow_runtime USING (taskflow_org.role_for(org_id)='owner') WITH CHECK (taskflow_org.role_for(org_id)='owner');
GRANT SELECT, INSERT ON public.organizations TO taskflow_runtime;
GRANT SELECT (id,org_id,user_id), DELETE ON public.organization_members TO taskflow_runtime;
GRANT SELECT, DELETE, INSERT (digest,org_id,email,expires_at) ON public.organization_invitations TO taskflow_runtime;

CREATE TABLE taskflow_org.events (
  org_id uuid NOT NULL, actor text NOT NULL, kind text NOT NULL, subject text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX org_events_subject ON taskflow_org.events(org_id,subject,kind,at);
REVOKE ALL ON taskflow_org.events FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
CREATE FUNCTION taskflow_org.record_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='organizations' THEN
    INSERT INTO taskflow_org.events VALUES (NEW.id,NEW.owner_id,'created',NEW.owner_id,clock_timestamp());
  ELSIF TG_TABLE_NAME='organization_members' AND TG_OP='DELETE' THEN
    DELETE FROM public.organization_invitations WHERE org_id=OLD.org_id AND email=OLD.joined_via AND accepted_by IS NULL;
    INSERT INTO taskflow_org.events VALUES (OLD.org_id,current_setting('taskflow.clerk_user_id'),'removed',OLD.user_id,clock_timestamp());
  ELSIF TG_TABLE_NAME='organization_members' THEN
    INSERT INTO taskflow_org.events VALUES (NEW.org_id,current_setting('taskflow.clerk_user_id'),'joined',NEW.user_id,clock_timestamp());
  ELSE
    INSERT INTO taskflow_org.events VALUES (coalesce(NEW.org_id,OLD.org_id),current_setting('taskflow.clerk_user_id'),lower(TG_OP)||'_invite','invitation',clock_timestamp());
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER org_created AFTER INSERT ON public.organizations FOR EACH ROW EXECUTE FUNCTION taskflow_org.record_event();
CREATE TRIGGER org_membership_event AFTER INSERT OR DELETE ON public.organization_members FOR EACH ROW EXECUTE FUNCTION taskflow_org.record_event();
CREATE TRIGGER org_invitation_event AFTER INSERT OR DELETE ON public.organization_invitations FOR EACH ROW EXECUTE FUNCTION taskflow_org.record_event();

-- The Worker supplies verified addresses directly from the server-side identity adapter.
CREATE FUNCTION taskflow_org.redeem(secret_digest text, addresses jsonb, confirm_join boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE invite public.organization_invitations%ROWTYPE; target uuid; membership uuid; v_actor text := nullif(current_setting('taskflow.clerk_user_id',true),''); org public.organizations%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RETURN NULL; END IF;
  SELECT org_id INTO target FROM public.organization_invitations WHERE digest=secret_digest;
  IF target IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(target::text,1));
  SELECT * INTO invite FROM public.organization_invitations WHERE digest=secret_digest;
  IF NOT FOUND OR invite.expires_at<=clock_timestamp() OR NOT (addresses ? invite.email) THEN RETURN NULL; END IF;
  SELECT * INTO STRICT org FROM public.organizations WHERE id=target;
  IF EXISTS (SELECT FROM taskflow_org.events WHERE org_id=target AND subject=v_actor AND kind='removed' AND at >= invite.issued_at) THEN RETURN NULL; END IF;
  IF invite.accepted_by IS NOT NULL AND NOT EXISTS (SELECT FROM public.organization_members WHERE id=invite.accepted_by AND user_id=v_actor) THEN RETURN NULL; END IF;
  IF confirm_join AND invite.accepted_by IS NULL AND org.owner_id<>v_actor THEN
    INSERT INTO public.organization_members(org_id,user_id,joined_via) VALUES(target,v_actor,invite.email)
      ON CONFLICT (org_id,user_id) DO NOTHING;
    SELECT id INTO STRICT membership FROM public.organization_members WHERE org_id=target AND user_id=v_actor;
    UPDATE public.organization_invitations SET accepted_by=membership WHERE digest=secret_digest;
  END IF;
  RETURN jsonb_build_object('id',org.id,'name',org.name);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA taskflow_org FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT EXECUTE ON FUNCTION taskflow_org.role_for(uuid), taskflow_org.redeem(text,jsonb,boolean) TO taskflow_runtime;
CREATE FUNCTION taskflow_org.recent_issues(target uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT count(*) FROM taskflow_org.events WHERE kind='insert_invite' AND at>now()-interval '1 hour'
    AND (org_id=target OR actor=current_setting('taskflow.clerk_user_id',true)) AND taskflow_org.role_for(target)='owner'
$$;
REVOKE ALL ON FUNCTION taskflow_org.recent_issues(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION taskflow_org.recent_issues(uuid) TO taskflow_runtime;
