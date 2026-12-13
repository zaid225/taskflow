# Workspace logos

Use a dedicated development project for local writes. Keep credentials in the ignored root .dev.vars or Worker secrets. Never prefix storage credentials with VITE_. Clerk still authenticates the app. Supabase S3 credentials have broad storage access, so the Worker checks membership and write permissions before deriving object paths from validated organization and project IDs.

## S3 configuration

Set SUPABASE_URL to the HTTPS endpoint ending in /storage/v1/s3 from Supabase Storage. Set SUPABASE_BUCKET_REGION, SUPABASE_STORAGE_ACCESS_KEY_ID and SUPABASE_STORAGE_SECRET_KEY from the same project. The Worker signs path-style requests using aws4fetch. Run this read-only check.

```sh
node --env-file=.dev.vars scripts/workspace-storage.mjs
```

S3 HEAD confirms access only. Before enabling uploads, verify that taskflow-workspace-logos is private in the Storage dashboard. Restrict uploads to image/png and 307200 bytes there for defense in depth. The Worker enforces both restrictions independently. Review existing storage.objects policies for unintended access. S3 mode never provisions or reconfigures a bucket.

## Alternative REST configuration

Use the project HTTPS origin for SUPABASE_URL and a dedicated Supabase sb_secret_ key for SUPABASE_STORAGE_SECRET_KEY. Omit the S3 access ID and region. The same check verifies bucket settings. Only in REST mode, after confirming the project and approving creation, appending --create provisions a missing bucket. Existing settings remain unchanged.

## Staging checks

Save distinct logos for an organization and project, reload as a member, verify a nonmember gets 404, remove the project logo and confirm the organization logo remains. The sidebar shares the organization logo cache. No old objects are migrated.
