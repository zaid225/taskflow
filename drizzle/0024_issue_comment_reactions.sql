CREATE TABLE "issue_comment_reactions" (
	"comment_id" uuid NOT NULL,
	"actor" varchar(255) NOT NULL,
	"reaction" varchar(12) NOT NULL,
	CONSTRAINT "issue_comment_reactions_comment_id_actor_reaction_pk" PRIMARY KEY("comment_id","actor","reaction"),
	CONSTRAINT "issue_comment_reaction_type" CHECK ("issue_comment_reactions"."reaction" IN ('like', 'celebrate', 'eyes'))
);
--> statement-breakpoint
ALTER TABLE "issue_comment_reactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "issue_comment_reactions" ADD CONSTRAINT "issue_comment_reactions_comment_id_project_issue_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."project_issue_comments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
REVOKE ALL ON public.issue_comment_reactions FROM PUBLIC, anon, authenticated, service_role, taskflow_runtime;
GRANT SELECT, INSERT (comment_id, actor, reaction), DELETE ON public.issue_comment_reactions TO taskflow_runtime;

CREATE POLICY issue_reactions_read ON public.issue_comment_reactions FOR SELECT TO taskflow_runtime
USING (EXISTS (SELECT FROM public.project_issue_comments c WHERE c.id = comment_id));

CREATE POLICY issue_reactions_add ON public.issue_comment_reactions FOR INSERT TO taskflow_runtime
WITH CHECK (actor = nullif(current_setting('taskflow.clerk_user_id', true), '')
  AND EXISTS (SELECT FROM public.project_issue_comments c WHERE c.id = comment_id));

CREATE POLICY issue_reactions_remove ON public.issue_comment_reactions FOR DELETE TO taskflow_runtime
USING (actor = nullif(current_setting('taskflow.clerk_user_id', true), '')
  AND EXISTS (SELECT FROM public.project_issue_comments c WHERE c.id = comment_id));
