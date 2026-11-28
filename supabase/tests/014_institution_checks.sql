select count(*)=0 as no_paid_institution_offers from fc_private.institution_offers;
select count(*)=0 as no_paid_institution_credits from fc_private.institution_paid_grants;
select not has_table_privilege('service_role','public.memberships','INSERT') and not has_table_privilege('service_role','public.licenses','INSERT') as no_direct_provisioning;
select not has_function_privilege('anon','public.fc_institution_invite(uuid,text,text)','EXECUTE') and has_function_privilege('authenticated','public.fc_institution_accept(text)','EXECUTE') as authenticated_team;
-- Integration cases: distinct tenants, email mismatch, expired/reused invitation, MFA, owner protected, concurrent reserve/revoke, topup idempotency, expiration, aggregate only.
