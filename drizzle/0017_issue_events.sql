CREATE TABLE "issue_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"revision" integer NOT NULL,
	"actor" varchar(255),
	"before" varchar(16),
	"after" varchar(16) NOT NULL,
	"points" integer,
	"changed" text[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "issue_events" ADD CONSTRAINT "issue_events_item_organization_work_items_id_fk" FOREIGN KEY ("item") REFERENCES "public"."organization_work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_event_lookup" ON "issue_events" USING btree ("item","at");--> statement-breakpoint
REVOKE ALL ON public.issue_events FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
GRANT SELECT ON public.issue_events TO taskflow_runtime;
CREATE POLICY visible_issue_events ON public.issue_events FOR SELECT TO taskflow_runtime
USING (EXISTS (SELECT 1 FROM public.organization_work_items w WHERE w.id=item));
--> statement-breakpoint
CREATE FUNCTION taskflow_org.record_ticket_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE fields text[]; prior text;
BEGIN
  IF TG_OP='INSERT' THEN
    fields:=ARRAY['created'];
  ELSE
    prior:=coalesce(OLD.stage,OLD.status::text);
    SELECT array_agg(field ORDER BY field) INTO fields
    FROM unnest(ARRAY['title','description','assignee','labels','points','priority','due_date','start_date','blockers','parent_id']) AS field
    WHERE to_jsonb(OLD)->field IS DISTINCT FROM to_jsonb(NEW)->field;
    IF prior IS DISTINCT FROM coalesce(NEW.stage,NEW.status::text) THEN fields:=array_append(fields,'status'); END IF;
    IF fields IS NULL THEN RETURN NEW; END IF;
  END IF;
  INSERT INTO public.issue_events(item,revision,actor,"before","after",points,changed)
  VALUES(NEW.id,NEW.revision,nullif(current_setting('taskflow.clerk_user_id',true),''),prior,coalesce(NEW.stage,NEW.status::text),NEW.points,fields);
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION taskflow_org.record_ticket_change() FROM PUBLIC,anon,authenticated,service_role,taskflow_runtime;
CREATE TRIGGER record_ticket_change AFTER INSERT OR UPDATE ON public.organization_work_items
FOR EACH ROW WHEN (NEW.kind='ticket') EXECUTE FUNCTION taskflow_org.record_ticket_change();
