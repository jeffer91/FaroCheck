-- Run against dedicated FaroCheck database after 001 and 002.
-- Read-only structural checks; separate multi-tenant access and upload tests required.
select id,public,file_size_limit,allowed_mime_types from storage.buckets where id in ('fc-review-inputs','fc-review-reports','fc-institution-memory','fc-global-sources') order by id;
select count(*)=4 and bool_and(not public) as four_private_buckets from storage.buckets where id in ('fc-review-inputs','fc-review-reports','fc-institution-memory','fc-global-sources');
select relrowsecurity as asset_rls_enabled from pg_class where oid='public.file_assets'::regclass;
select not has_table_privilege('anon','public.file_assets','SELECT') and not has_table_privilege('authenticated','public.file_assets','SELECT') and not has_table_privilege('authenticated','public.file_assets','INSERT') as client_metadata_denied;
select not has_function_privilege('authenticated','public.reserve_review(uuid,uuid,uuid)','EXECUTE') and not has_function_privilege('authenticated','public.finish_review(uuid,boolean,jsonb,jsonb)','EXECUTE') as privileged_credit_operations_denied;
select policyname,permissive,roles,cmd from pg_policies where schemaname='storage' and tablename='objects' and policyname='fc_private_buckets_server_only';
