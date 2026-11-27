-- Read-only structure checks. Functional concurrency and fencing tests must be run on dedicated project.
select relrowsecurity as queue_rls from pg_class where oid='fc_private.core_jobs'::regclass;
select not has_table_privilege('authenticated','fc_private.core_jobs','SELECT') and not has_table_privilege('service_role','fc_private.core_jobs','INSERT') as direct_queue_access_denied;
select not has_function_privilege('authenticated','public.fc_claim_job()','EXECUTE') and not has_function_privilege('anon','public.fc_enqueue_learning(text,uuid)','EXECUTE') and not has_function_privilege('authenticated','public.fc_settle_job(uuid,uuid,boolean,boolean,text)','EXECUTE') as privileged_rpc_denied;
select has_function_privilege('service_role','public.fc_claim_job()','EXECUTE') as worker_rpc_allowed;
select indexname from pg_indexes where schemaname='fc_private' and tablename='core_jobs';
