select provider,enabled,daily_cap,min_interval_seconds from fc_private.provider_policy order by provider;
select count(*)=3 and bool_and(not enabled) as disabled_initially from fc_private.provider_policy;
select not has_table_privilege('authenticated','fc_private.provider_calls','SELECT') and not has_table_privilege('service_role','fc_private.provider_policy','UPDATE') as private_policy;
select not has_function_privilege('authenticated','public.fc_provider_reserve(text,text)','EXECUTE') and has_function_privilege('service_role','public.fc_provider_reserve(text,text)','EXECUTE') as rpc_access;
-- Run concurrency, cooldown, rolling window, priority and no-approval tests on dedicated database.
