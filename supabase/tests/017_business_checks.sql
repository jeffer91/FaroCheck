select has_function_privilege('authenticated','public.fc_business_snapshot(int)','EXECUTE') and not has_function_privilege('anon','public.fc_business_snapshot(int)','EXECUTE') as auth_only;
select not has_function_privilege('anon','public.fc_business_offer_draft(jsonb)','EXECUTE') as draft_auth_only;
-- JWT tests: ordinary customer, institutional admin, control_admin, business_admin aal1, business_admin aal2, revoked role.
-- Seed synthetic captures/refunds in separate test DB: date boundary UTC-05, refunds for previous capture, duplicate events, no leaked card data or documents, disabled draft, pause immutable offer.
