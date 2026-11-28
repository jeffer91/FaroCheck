select has_function_privilege('authenticated','public.fc_my_review_history(uuid,text,int)','EXECUTE') and not has_function_privilege('anon','public.fc_my_review_history(uuid,text,int)','EXECUTE') as history_owner_session;
select has_function_privilege('authenticated','public.fc_my_report_asset(uuid,text)','EXECUTE') and not has_function_privilege('anon','public.fc_my_report_asset(uuid,text)','EXECUTE') as download_owner_session;
-- Test two owners in same institution, admin, outsider, expired assets, revoked membership, pagination and status filter with JWT.
