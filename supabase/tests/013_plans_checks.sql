select count(*)=0 as no_paid_offers from fc_private.individual_offers;
select count(*)=0 as no_paid_cycles from fc_private.individual_paid_cycles;
select not has_table_privilege('service_role','public.credit_grants','INSERT') and not has_table_privilege('authenticated','fc_private.individual_paid_cycles','INSERT') as cannot_mint_directly;
select has_function_privilege('anon','public.fc_individual_catalog()','EXECUTE') and not has_function_privilege('anon','public.fc_my_individual_credits()','EXECUTE') as scope;
-- Functional test matrix: month rollover UTC-05, parallel grant generation, active grants filtering,
-- expiry, failed reservations, concurrent consumption, immutable offer version, duplicate payment ref,
-- overlapping subscription cycles, cross-account grant, expired package, unauthorized role.
