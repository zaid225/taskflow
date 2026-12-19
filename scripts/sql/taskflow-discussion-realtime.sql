-- Optional Supabase-only installation after 0003 and native Clerk integration.
-- Transactional, separate approval required. This reserves taskflow:ticket: topics.
BEGIN;
CREATE SCHEMA taskflow_discussion_private;
REVOKE ALL ON SCHEMA taskflow_discussion_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA taskflow_discussion_private TO authenticated;

CREATE FUNCTION taskflow_discussion_private.can_receive(topic text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT FROM public.tasks t
    WHERE t.id = CASE WHEN topic ~ '^taskflow:ticket:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
      THEN split_part(topic, ':', 3)::uuid END
      AND (t.user_id = (SELECT auth.jwt()->>'sub') OR EXISTS (
        SELECT FROM public.project_tickets pt JOIN public.ticket_project_members m ON m.project_id = pt.project_id
        WHERE pt.ticket_id = t.id AND m.member_id = (SELECT auth.jwt()->>'sub')
      ))
  )
$$;
REVOKE ALL ON FUNCTION taskflow_discussion_private.can_receive(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION taskflow_discussion_private.can_receive(text) TO authenticated;

CREATE POLICY taskflow_ticket_receive ON realtime.messages FOR SELECT TO authenticated
USING (extension = 'broadcast' AND taskflow_discussion_private.can_receive((SELECT realtime.topic())));
CREATE POLICY taskflow_ticket_read_guard ON realtime.messages AS RESTRICTIVE FOR SELECT TO authenticated
USING ((SELECT realtime.topic()) NOT LIKE 'taskflow:ticket:%' OR
  (extension = 'broadcast' AND taskflow_discussion_private.can_receive((SELECT realtime.topic()))));
CREATE POLICY taskflow_ticket_anon_guard ON realtime.messages AS RESTRICTIVE FOR SELECT TO anon
USING ((SELECT realtime.topic()) NOT LIKE 'taskflow:ticket:%');
CREATE POLICY taskflow_ticket_send_guard ON realtime.messages AS RESTRICTIVE FOR INSERT TO anon, authenticated
WITH CHECK ((SELECT realtime.topic()) NOT LIKE 'taskflow:ticket:%');

CREATE FUNCTION taskflow_discussion_private.notify_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM realtime.send('{}'::jsonb, 'changed', 'taskflow:ticket:' || NEW.ticket_id::text, true);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Discussion refresh unavailable (%)', SQLSTATE;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION taskflow_discussion_private.notify_change() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER ticket_comment_changed AFTER INSERT OR UPDATE ON public.ticket_comments
  FOR EACH ROW EXECUTE FUNCTION taskflow_discussion_private.notify_change();
CREATE FUNCTION taskflow_discussion_private.notify_membership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ticket uuid;
BEGIN
  FOR ticket IN SELECT pt.ticket_id FROM public.project_tickets pt
    WHERE pt.project_id = COALESCE(NEW.project_id, OLD.project_id)
  LOOP
    PERFORM realtime.send('{}'::jsonb, 'changed', 'taskflow:ticket:' || ticket::text, true);
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Discussion refresh unavailable (%)', SQLSTATE;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION taskflow_discussion_private.notify_membership() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER ticket_project_access_changed AFTER INSERT OR DELETE ON public.ticket_project_members
  FOR EACH ROW EXECUTE FUNCTION taskflow_discussion_private.notify_membership();
COMMIT;
