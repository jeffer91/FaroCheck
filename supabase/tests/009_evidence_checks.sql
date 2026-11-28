select not has_function_privilege('anon','public.fc_verify_memory_evidence(uuid,uuid,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.fc_verify_memory_evidence(uuid,uuid,jsonb)','EXECUTE') as client_denied;
select has_function_privilege('service_role','public.fc_verify_memory_evidence(uuid,uuid,jsonb)','EXECUTE') as worker_allowed;
-- Functional cases: wrong tenant, revoked source, expired job, incorrect token, duplicate keys, altered chunk hash, empty list.
