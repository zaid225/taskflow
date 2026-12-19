-- Optional after taskflow-workspace-realtime.sql. Reapply after adding team tables.
BEGIN;
DO $$
BEGIN
  IF to_regprocedure('taskflow_inbox_private.can_receive(text)') IS NULL THEN
    RAISE EXCEPTION 'Install private inbox authorization first';
  END IF;
END $$;

-- One signal per scope per statement, including bulk board changes.
CREATE OR REPLACE FUNCTION taskflow_inbox_private.refresh_workspace() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target uuid;
  workspace uuid;
  project uuid;
  recipient text;
  visible boolean;
  guests_allowed uuid[];
  kind text := TG_ARGV[1];
BEGIN
  FOR target IN SELECT DISTINCT (to_jsonb(c)->>TG_ARGV[0])::uuid FROM changes c LOOP
    visible := kind IN ('documents','rules');
    guests_allowed := '{}';
    project := NULL;
    IF kind = 'project' THEN
      project := target;
      SELECT p.org_id INTO workspace FROM public.organization_projects p WHERE p.id = project;
      IF TG_TABLE_NAME IN ('organization_work_items','team_spaces') AND to_regclass('public.team_spaces') IS NOT NULL THEN
        SELECT s.private = 0, s.guests INTO visible, guests_allowed FROM public.team_spaces s WHERE s.id = project;
      END IF;
      IF TG_TABLE_NAME = 'team_spaces' AND TG_OP = 'UPDATE' THEN
        -- Counter increments already have a work-item signal. Include former
        -- viewers once when removing preview access, even for public → private.
        IF NOT EXISTS (SELECT FROM prior a JOIN changes b USING (id)
          WHERE a.id = project AND (a.private,a.guests,a.config) IS DISTINCT FROM (b.private,b.guests,b.config))
        THEN CONTINUE; END IF;
        SELECT visible OR a.private = 0, guests_allowed || a.guests
          INTO visible, guests_allowed FROM prior a WHERE a.id = project;
      END IF;
    ELSE
      workspace := target;
    END IF;
    FOR recipient IN
      SELECT o.owner_id FROM public.organizations o WHERE o.id = workspace
      UNION
      SELECT m.user_id FROM public.organization_members m
      WHERE m.org_id = workspace AND (visible OR m.id = ANY(guests_allowed) OR EXISTS (
        SELECT FROM public.organization_project_editors e WHERE e.project_id = project AND e.member_id = m.id
      ))
    LOOP
      PERFORM realtime.send('{}'::jsonb, kind, 'taskflow:inbox:' || workspace::text || ':' || recipient, true);
    END LOOP;
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Workspace refresh unavailable (%)', SQLSTATE;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION taskflow_inbox_private.refresh_workspace() FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;

DO $$
DECLARE
  spec record;
  op text;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    ('organization_work_items','project_id','project'),
    ('organization_projects','id','project'),
    ('organization_project_editors','project_id','project'),
    ('project_ticket_plans','project_id','project'),
    ('organization_members','org_id','directory'),
    ('workspace_documents','org_id','documents'),
    ('workspace_rules','org_id','rules'),
    ('project_views','project_id','project'),
    ('project_records','project_id','project'),
    ('workspace_teams','org_id','directory'),
    ('team_spaces','id','project'),
    ('team_managers','team','project')
  ) AS targets(rel, field, kind) LOOP
    IF to_regclass('public.' || spec.rel) IS NULL THEN CONTINUE; END IF;
    FOREACH op IN ARRAY ARRAY['INSERT','UPDATE','DELETE'] LOOP
      EXECUTE format('CREATE OR REPLACE TRIGGER %I AFTER %s ON public.%I REFERENCING %s TABLE AS changes
        FOR EACH STATEMENT EXECUTE FUNCTION taskflow_inbox_private.refresh_workspace(%L,%L)',
        'taskflow_refresh_' || lower(op), op, spec.rel, CASE WHEN op='DELETE' THEN 'OLD'
          WHEN spec.rel='team_spaces' AND op='UPDATE' THEN 'OLD TABLE AS prior NEW' ELSE 'NEW' END,
        spec.field, spec.kind);
    END LOOP;
  END LOOP;
END $$;
COMMIT;
