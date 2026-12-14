CREATE UNIQUE INDEX "tasks_id_user_id_unique" ON "public"."tasks" USING btree ("id","user_id");
--> statement-breakpoint
CREATE TABLE "public"."subtasks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "task_id" uuid NOT NULL,
  "user_id" varchar(255) NOT NULL,
  "title" varchar(160) NOT NULL,
  "completed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "subtasks_title_length" CHECK (length(regexp_replace("title", '^[[:space:]]+|[[:space:]]+$', '', 'g')) >= 3),
  CONSTRAINT "subtasks_parent_owner_fk"
    FOREIGN KEY ("task_id","user_id") REFERENCES "public"."tasks" ("id","user_id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "subtasks_parent_owner_created_idx" ON "public"."subtasks" USING btree ("task_id","user_id","created_at","id");
--> statement-breakpoint
ALTER TABLE "public"."subtasks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE public.subtasks FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
CREATE POLICY subtasks_clerk_owner ON public.subtasks
  FOR ALL TO CURRENT_USER
  USING (user_id = NULLIF(current_setting('taskflow.clerk_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('taskflow.clerk_user_id', true), ''));
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taskflow_runtime') THEN
    ALTER POLICY subtasks_clerk_owner ON public.subtasks TO taskflow_runtime;
    REVOKE ALL ON TABLE public.subtasks FROM taskflow_runtime;
    GRANT SELECT, DELETE ON TABLE public.subtasks TO taskflow_runtime;
    GRANT INSERT (task_id, user_id, title), UPDATE (title, completed_at)
      ON TABLE public.subtasks TO taskflow_runtime;
  END IF;
END
$$;
