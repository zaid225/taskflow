ALTER TABLE "organization_projects" ADD COLUMN "description" varchar(500) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "description" varchar(500) DEFAULT '' NOT NULL;
--> statement-breakpoint
GRANT UPDATE(name, description) ON public.organizations, public.organization_projects TO taskflow_runtime;
CREATE POLICY org_settings_owner ON public.organizations FOR UPDATE TO taskflow_runtime
  USING (taskflow_org.role_for(id) = 'owner')
  WITH CHECK (taskflow_org.role_for(id) = 'owner');
