select not has_function_privilege('anon','public.fc_document_asset(uuid,uuid,uuid)','EXECUTE') and not has_function_privilege('authenticated','public.fc_document_asset(uuid,uuid,uuid)','EXECUTE') as client_denied;
select has_function_privilege('service_role','public.fc_document_asset(uuid,uuid,uuid)','EXECUTE') as trusted_worker_allowed;
-- Test valid review, wrong token, expired lease, revoked membership, wrong tenant, absent hash,
-- multiple inputs and approved/unapproved learning assets in dedicated environment.
