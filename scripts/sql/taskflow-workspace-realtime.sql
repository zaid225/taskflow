-- Optional Supabase installation after 0012. Reserve only taskflow:inbox: topics.
BEGIN;
CREATE SCHEMA taskflow_inbox_private;
REVOKE ALL ON SCHEMA taskflow_inbox_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA taskflow_inbox_private TO authenticated;

CREATE FUNCTION taskflow_inbox_private.can_receive(channel text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH identity AS (SELECT auth.jwt()->>'sub' AS actor)
  SELECT EXISTS (
    SELECT FROM public.organizations o CROSS JOIN identity i
    WHERE o.id = CASE WHEN split_part(channel, ':', 3) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      THEN split_part(channel, ':', 3)::uuid END
      AND channel = 'taskflow:inbox:' || o.id::text || ':' || i.actor
      AND (o.owner_id = i.actor OR EXISTS (
        SELECT FROM public.organization_members m WHERE m.org_id = o.id AND m.user_id = i.actor
      ))
  )
$$;
REVOKE ALL ON FUNCTION taskflow_inbox_private.can_receive(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION taskflow_inbox_private.can_receive(text) TO authenticated;

CREATE POLICY taskflow_inbox_receive ON realtime.messages FOR SELECT TO authenticated
USING (extension = 'broadcast' AND taskflow_inbox_private.can_receive((SELECT realtime.topic())));
CREATE POLICY taskflow_inbox_guard ON realtime.messages AS RESTRICTIVE FOR SELECT TO authenticated
USING ((SELECT realtime.topic()) NOT LIKE 'taskflow:inbox:%' OR
  (extension = 'broadcast' AND taskflow_inbox_private.can_receive((SELECT realtime.topic()))));
CREATE POLICY taskflow_inbox_anon ON realtime.messages AS RESTRICTIVE FOR SELECT TO anon
USING ((SELECT realtime.topic()) NOT LIKE 'taskflow:inbox:%');
CREATE POLICY taskflow_inbox_send ON realtime.messages AS RESTRICTIVE FOR INSERT TO anon, authenticated
WITH CHECK ((SELECT realtime.topic()) NOT LIKE 'taskflow:inbox:%');

-- An unavailable notification service must not roll back comments or receipts.
CREATE FUNCTION taskflow_inbox_private.signal(org uuid, recipient text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM realtime.send('{}'::jsonb, 'changed', 'taskflow:inbox:' || org::text || ':' || recipient, true);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Workspace inbox signal failed (%)', SQLSTATE;
END $$;
REVOKE ALL ON FUNCTION taskflow_inbox_private.signal(uuid,text) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION taskflow_inbox_private.notify_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  project uuid;
  workspace uuid;
  recipient text;
BEGIN
  IF TG_TABLE_NAME = 'inbox_receipts' THEN
    SELECT p.org_id INTO workspace FROM public.project_issue_comments c
      JOIN public.organization_work_items w ON w.id = c.item_id
      JOIN public.organization_projects p ON p.id = w.project_id
      WHERE c.id = NEW.comment_id;
    IF FOUND THEN PERFORM taskflow_inbox_private.signal(workspace, NEW.actor); END IF;
  ELSIF TG_TABLE_NAME = 'organization_project_editors' THEN
    PERFORM taskflow_inbox_private.signal(m.org_id, m.user_id)
      FROM public.organization_members m WHERE m.id = OLD.member_id;
  ELSIF TG_TABLE_NAME = 'organization_members' THEN
    PERFORM taskflow_inbox_private.signal(OLD.org_id, OLD.user_id);
  ELSE
    SELECT p.id, p.org_id INTO project, workspace FROM public.organization_work_items w
      JOIN public.organization_projects p ON p.id = w.project_id WHERE w.id = NEW.item_id;
    FOR recipient IN
      SELECT owner_id FROM public.organizations WHERE id = workspace
      UNION
      SELECT m.user_id FROM public.organization_project_editors e
        JOIN public.organization_members m ON m.id = e.member_id
        WHERE e.project_id = project AND m.org_id = workspace
    LOOP
      IF recipient <> NEW.author THEN PERFORM taskflow_inbox_private.signal(workspace, recipient); END IF;
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION taskflow_inbox_private.notify_change() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER workspace_discussion_added AFTER INSERT ON public.project_issue_comments
  FOR EACH ROW EXECUTE FUNCTION taskflow_inbox_private.notify_change();
CREATE TRIGGER workspace_inbox_read AFTER INSERT ON public.inbox_receipts
  FOR EACH ROW EXECUTE FUNCTION taskflow_inbox_private.notify_change();
CREATE TRIGGER workspace_project_removed AFTER DELETE ON public.organization_project_editors
  FOR EACH ROW EXECUTE FUNCTION taskflow_inbox_private.notify_change();
CREATE TRIGGER workspace_member_removed AFTER DELETE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION taskflow_inbox_private.notify_change();
COMMIT;
