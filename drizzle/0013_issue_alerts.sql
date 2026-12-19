CREATE TABLE "alert_preferences" (
	"org" uuid NOT NULL,
	"actor" varchar(255) NOT NULL,
	"muted" text[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alert_preferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "issue_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item" uuid NOT NULL,
	"recipient" varchar(255) NOT NULL,
	"kind" varchar(16) NOT NULL,
	"detail" varchar(160) NOT NULL,
	"source" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	"seen" timestamp with time zone,
	CONSTRAINT "alert_kind" CHECK ("issue_alerts"."kind" in ('assignment','status','priority','due','mention','reply','comment'))
);
--> statement-breakpoint
ALTER TABLE "issue_alerts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "push_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org" uuid NOT NULL,
	"actor" varchar(255) NOT NULL,
	"endpoint" varchar(1800) NOT NULL,
	"cursor_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retry_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "push_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "alert_preferences" ADD CONSTRAINT "alert_preferences_org_organizations_id_fk" FOREIGN KEY ("org") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_alerts" ADD CONSTRAINT "issue_alerts_item_organization_work_items_id_fk" FOREIGN KEY ("item") REFERENCES "public"."organization_work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_org_organizations_id_fk" FOREIGN KEY ("org") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alert_preferences_key" ON "alert_preferences" USING btree ("org","actor");--> statement-breakpoint
CREATE UNIQUE INDEX "alert_source" ON "issue_alerts" USING btree ("item","recipient","kind","source");--> statement-breakpoint
CREATE INDEX "alert_history" ON "issue_alerts" USING btree ("recipient","created","id");--> statement-breakpoint
CREATE UNIQUE INDEX "push_device_key" ON "push_devices" USING btree ("org","endpoint");--> statement-breakpoint
CREATE INDEX "push_actor" ON "push_devices" USING btree ("actor","org");
--> statement-breakpoint
REVOKE ALL ON public.issue_alerts, public.alert_preferences, public.push_devices
 FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, UPDATE(seen) ON public.issue_alerts TO taskflow_runtime;
GRANT SELECT, INSERT, UPDATE(muted) ON public.alert_preferences TO taskflow_runtime;
GRANT SELECT, INSERT(org,actor,endpoint), DELETE ON public.push_devices TO taskflow_runtime;
CREATE POLICY personal_alert ON public.issue_alerts TO taskflow_runtime
 USING (recipient=nullif(current_setting('taskflow.clerk_user_id',true),'')
   AND EXISTS (SELECT FROM public.organization_work_items w WHERE w.id=item));
CREATE POLICY personal_preferences ON public.alert_preferences TO taskflow_runtime
 USING (actor=nullif(current_setting('taskflow.clerk_user_id',true),'') AND taskflow_org.role_for(org) IS NOT NULL);
CREATE POLICY personal_device ON public.push_devices TO taskflow_runtime
 USING (actor=nullif(current_setting('taskflow.clerk_user_id',true),'') AND taskflow_org.role_for(org) IS NOT NULL);

CREATE FUNCTION taskflow_org.alert_audience(target uuid)
RETURNS TABLE(workspace uuid, person text, handle text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p.org_id,o.owner_id::text,'owner' FROM public.organization_projects p
 JOIN public.organizations o ON o.id=p.org_id WHERE p.id=target
 UNION ALL
 SELECT p.org_id,m.user_id::text,m.id::text FROM public.organization_projects p
 JOIN public.organization_project_editors e ON e.project_id=p.id
 JOIN public.organization_members m ON m.id=e.member_id AND m.org_id=p.org_id WHERE p.id=target
$$;

CREATE FUNCTION taskflow_org.new_alert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE workspace uuid;
BEGIN
 SELECT p.org_id INTO workspace FROM public.organization_work_items w
 JOIN public.organization_projects p ON p.id=w.project_id WHERE w.id=NEW.item;
 IF TG_OP='UPDATE' THEN
   IF to_regnamespace('taskflow_inbox_private') IS NOT NULL THEN
     PERFORM taskflow_inbox_private.signal(workspace,NEW.recipient);
   END IF;
   RETURN NEW;
 END IF;
 IF EXISTS (SELECT FROM public.alert_preferences a WHERE a.org=workspace AND a.actor=NEW.recipient AND NEW.kind=ANY(a.muted))
 THEN RETURN NULL; END IF;
 -- Comment inserts already signal the discussion inbox.
 IF NEW.kind IN ('assignment','priority','status','due') AND to_regnamespace('taskflow_inbox_private') IS NOT NULL THEN
   PERFORM taskflow_inbox_private.signal(workspace,NEW.recipient);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER filter_alert BEFORE INSERT ON public.issue_alerts FOR EACH ROW EXECUTE FUNCTION taskflow_org.new_alert();

CREATE TRIGGER issue_alert_seen AFTER UPDATE OF seen ON public.issue_alerts
 FOR EACH ROW WHEN (OLD.seen IS DISTINCT FROM NEW.seen) EXECUTE FUNCTION taskflow_org.new_alert();

CREATE FUNCTION taskflow_org.issue_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE viewer record; previous text; current_stage text; change_id text := gen_random_uuid()::text;
BEGIN
 IF NEW.kind <> 'ticket' THEN RETURN NULL; END IF;
 previous := coalesce(OLD.stage,OLD.status::text);
 current_stage := coalesce(NEW.stage,NEW.status::text);
 FOR viewer IN SELECT * FROM taskflow_org.alert_audience(NEW.project_id)
 WHERE person <> current_setting('taskflow.clerk_user_id',true)
 LOOP
   IF OLD.assignee IS DISTINCT FROM NEW.assignee AND viewer.handle IN (OLD.assignee,NEW.assignee) THEN
     INSERT INTO public.issue_alerts(item,recipient,kind,source,detail)
     VALUES (NEW.id,viewer.person,'assignment',change_id,
       CASE WHEN viewer.handle=NEW.assignee THEN 'Assigned to you' ELSE 'You are no longer assigned' END);
   END IF;
   IF viewer.handle=NEW.assignee OR EXISTS(SELECT FROM public.issue_subscriptions s WHERE s.actor=viewer.person AND s.item=NEW.id) THEN
     IF previous IS DISTINCT FROM current_stage THEN
       INSERT INTO public.issue_alerts(item,recipient,kind,source,detail)
       VALUES (NEW.id,viewer.person,'status',change_id,replace(previous||' → '||current_stage,'_',' '));
     END IF;
     IF OLD.priority IS DISTINCT FROM NEW.priority THEN
       INSERT INTO public.issue_alerts(item,recipient,kind,source,detail)
       VALUES (NEW.id,viewer.person,'priority',change_id,OLD.priority::text||' → '||NEW.priority::text);
     END IF;
   END IF;
 END LOOP;
 RETURN NULL;
END $$;
CREATE TRIGGER issue_alert_change AFTER UPDATE OF assignee,status,stage,priority ON public.organization_work_items
 FOR EACH ROW EXECUTE FUNCTION taskflow_org.issue_changed();

CREATE FUNCTION taskflow_org.comment_alert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.issue_alerts(item,recipient,kind,source,detail)
 SELECT NEW.item_id,v.person,
   CASE WHEN strpos(NEW.body,'@['||v.handle||']')>0 THEN 'mention'
        WHEN parent_comment.author=v.person THEN 'reply' ELSE 'comment' END,
   NEW.id::text,left(NEW.body,160)
 FROM public.organization_work_items w CROSS JOIN LATERAL taskflow_org.alert_audience(w.project_id) v
 LEFT JOIN public.project_issue_comments parent_comment ON parent_comment.id=NEW.parent AND parent_comment.item_id=w.id
 WHERE w.id=NEW.item_id AND v.person<>NEW.author;
 RETURN NULL;
END $$;
CREATE TRIGGER issue_alert_comment AFTER INSERT ON public.project_issue_comments
 FOR EACH ROW EXECUTE FUNCTION taskflow_org.comment_alert();

CREATE FUNCTION taskflow_org.due_alerts() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO public.issue_alerts(item,recipient,kind,source,detail)
 SELECT w.id,v.person,'due',w.due_date::text,'Due on '||w.due_date::text
 FROM public.organization_work_items w CROSS JOIN LATERAL taskflow_org.alert_audience(w.project_id) v
 WHERE w.kind='ticket' AND w.due_date=(now() AT TIME ZONE 'Asia/Kolkata')::date
   AND w.status<>'done' AND w.stage IS DISTINCT FROM 'cancelled' AND w.assignee=v.handle
   AND NOT EXISTS (SELECT FROM public.alert_preferences pref WHERE pref.actor=v.person AND pref.org=v.workspace AND 'due'=ANY(pref.muted))
   AND NOT EXISTS (SELECT FROM public.issue_alerts a WHERE a.item=w.id AND a.recipient=v.person
     AND a.kind='due' AND a.source=w.due_date::text)
 ORDER BY w.id LIMIT 500 ON CONFLICT DO NOTHING
$$;

-- Scheduler-only entry points. Never return a title, issue, actor or comment.
CREATE FUNCTION taskflow_org.claim_push() RETURNS TABLE(device uuid,destination text,watermark timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 WITH batch AS (
   SELECT d.id FROM public.push_devices d
   WHERE d.retry_at <= now() AND EXISTS (
     SELECT FROM public.issue_alerts a
     JOIN public.organization_work_items w ON w.id=a.item
     CROSS JOIN LATERAL taskflow_org.alert_audience(w.project_id) v
     WHERE a.recipient=d.actor AND v.person=d.actor AND v.workspace=d.org AND a.seen IS NULL
       AND a.created>d.cursor_at AND a.created>now()-interval '24 hours'
       AND NOT EXISTS(SELECT FROM public.alert_preferences p WHERE p.actor=d.actor AND p.org=d.org AND a.kind=ANY(p.muted))
   ) ORDER BY d.retry_at LIMIT 25 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.push_devices d SET retry_at=now()+interval '5 minutes', attempts=attempts+1
 FROM batch WHERE d.id=batch.id RETURNING d.id,d.endpoint,now()
$$;
CREATE FUNCTION taskflow_org.finish_push(device uuid, watermark timestamptz, result text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF result='expired' THEN DELETE FROM public.push_devices WHERE id=device;
 ELSE
   UPDATE public.push_devices SET cursor_at=greatest(cursor_at,watermark), attempts=0,retry_at=now()
   WHERE id=device AND (result='sent' OR attempts>=5);
 END IF;
END $$;
REVOKE ALL ON FUNCTION taskflow_org.alert_audience(uuid), taskflow_org.issue_changed(), taskflow_org.comment_alert(),
 taskflow_org.new_alert(), taskflow_org.due_alerts(), taskflow_org.claim_push(), taskflow_org.finish_push(uuid,timestamptz,text)
 FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT EXECUTE ON FUNCTION taskflow_org.due_alerts(),taskflow_org.claim_push(),taskflow_org.finish_push(uuid,timestamptz,text)
 TO taskflow_runtime;
