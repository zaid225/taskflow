-- Optional Realtime authorization. Review and apply separately on Supabase.
-- Disable public Realtime channel access before enabling document presence.
BEGIN;

CREATE OR REPLACE FUNCTION taskflow_inbox_private.can_share_document_presence(channel text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH actor AS (SELECT nullif(auth.jwt()->>'sub','') AS id),
       target AS (
         SELECT CASE WHEN channel ~ '^taskflow:document:[0-9a-f-]{36}$'
             AND split_part(channel, ':', 3) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
           THEN split_part(channel, ':', 3)::uuid END AS id
       )
  SELECT EXISTS (
    SELECT FROM public.workspace_documents d
    JOIN public.organizations o ON o.id = d.org_id
    CROSS JOIN actor CROSS JOIN target
    WHERE d.id = target.id AND actor.id IS NOT NULL
      AND (o.owner_id = actor.id OR EXISTS (
        SELECT FROM public.organization_members m WHERE m.org_id = o.id AND m.user_id = actor.id
      ))
  )
$$;

REVOKE ALL ON FUNCTION taskflow_inbox_private.can_share_document_presence(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION taskflow_inbox_private.can_share_document_presence(text) TO authenticated;

CREATE POLICY taskflow_doc_presence_read ON realtime.messages FOR SELECT TO authenticated
USING (extension = 'presence' AND taskflow_inbox_private.can_share_document_presence((SELECT realtime.topic())));
CREATE POLICY taskflow_doc_presence_track ON realtime.messages FOR INSERT TO authenticated
WITH CHECK (extension = 'presence' AND taskflow_inbox_private.can_share_document_presence((SELECT realtime.topic())));
CREATE POLICY taskflow_doc_presence_read_guard ON realtime.messages AS RESTRICTIVE FOR SELECT TO authenticated
USING ((SELECT realtime.topic()) NOT LIKE 'taskflow:document:%' OR
  (extension = 'presence' AND taskflow_inbox_private.can_share_document_presence((SELECT realtime.topic()))));
CREATE POLICY taskflow_doc_presence_track_guard ON realtime.messages AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK ((SELECT realtime.topic()) NOT LIKE 'taskflow:document:%' OR
  (extension = 'presence' AND taskflow_inbox_private.can_share_document_presence((SELECT realtime.topic()))));
CREATE POLICY taskflow_doc_presence_anon_read ON realtime.messages AS RESTRICTIVE FOR SELECT TO anon
USING ((SELECT realtime.topic()) NOT LIKE 'taskflow:document:%');
CREATE POLICY taskflow_doc_presence_anon_write ON realtime.messages AS RESTRICTIVE FOR INSERT TO anon
WITH CHECK ((SELECT realtime.topic()) NOT LIKE 'taskflow:document:%');

COMMIT;
