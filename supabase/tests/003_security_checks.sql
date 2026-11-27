-- Read-only structure checks after migrations 001–003. Run against FaroCheck only.
select not has_schema_privilege('authenticated','fc_private','USAGE') and not has_schema_privilege('anon','fc_private','USAGE') as staff_schema_private;
select not has_function_privilege('anon','public.fc_staff_access()','EXECUTE') and has_function_privilege('authenticated','public.fc_staff_access()','EXECUTE') as staff_rpc_access;
select not has_function_privilege('anon','public.fc_can_download_report(uuid)','EXECUTE') as anonymous_report_denied;
select not has_function_privilege('authenticated','public.reserve_review(uuid,uuid,uuid)','EXECUTE') and not has_function_privilege('authenticated','public.finish_review(uuid,boolean,jsonb,jsonb)','EXECUTE') as credit_rpc_denied;
select not has_table_privilege('authenticated','public.credit_grants','INSERT') and not has_table_privilege('authenticated','public.credit_grants','UPDATE') and not has_table_privilege('authenticated','public.reviews','UPDATE') as direct_credit_mutation_denied;
select not has_table_privilege('authenticated','public.file_assets','SELECT') and not has_table_privilege('anon','public.file_assets','SELECT') as private_metadata_denied;
select not has_table_privilege('service_role','fc_private.audit_events','UPDATE') and not has_table_privilege('service_role','fc_private.audit_events','DELETE') and not has_table_privilege('service_role','fc_private.audit_events','TRUNCATE') as audit_append_only_for_service;
select count(*)=2 as tenant_foreign_keys_present from pg_constraint where conname in ('fc_grant_license_scope','fc_review_grant_scope');
select count(*)=2 and bool_and(relrowsecurity) as private_tables_rls from pg_class where oid in ('fc_private.staff_roles'::regclass,'fc_private.audit_events'::regclass);
-- Functional tests require verified test users and real JWTs: see docs/BLOQUE-03.md.
