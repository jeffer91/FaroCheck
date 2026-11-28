select has_function_privilege('authenticated','public.fc_control_snapshot()','EXECUTE') and not has_function_privilege('anon','public.fc_control_snapshot()','EXECUTE') as auth_only;
select not has_function_privilege('anon','public.fc_control_pause(text,text)','EXECUTE') as pause_auth_only;
-- Execute JWT cases: ordinary customer, institution admin, business_admin, control_admin aal1,
-- control_admin aal2, revoked staff; assert no private excerpts/keys/tenant IDs; pause provider/learning/publication and audit.
