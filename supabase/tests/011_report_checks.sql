select count(*)=0 as release_disabled from fc_private.report_releases where enabled;
select not has_function_privilege('authenticated','public.fc_publish_report(uuid,uuid,jsonb,uuid,uuid)','EXECUTE') as client_denied;
select not has_table_privilege('service_role','public.reviews','UPDATE') and not has_table_privilege('service_role','public.review_results','INSERT') as no_direct_completion;
select has_function_privilege('authenticated','public.fc_verify_report_code(uuid)','EXECUTE') and not has_function_privilege('anon','public.fc_verify_report_code(uuid)','EXECUTE') as confidential_verification;
