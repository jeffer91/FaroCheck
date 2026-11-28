select count(*)=3 and bool_and(not enabled) as gateways_disabled from fc_private.payment_providers;
select count(*)=0 as no_captures from fc_private.payment_captures;
select not has_function_privilege('authenticated','public.fc_settle_payment(jsonb)','EXECUTE') and not has_function_privilege('anon','public.fc_record_refund(jsonb)','EXECUTE') as clients_cannot_credit;
select not has_table_privilege('service_role','fc_private.payment_captures','INSERT') and not has_table_privilege('service_role','public.credit_grants','INSERT') as no_direct_credit;
-- Test exact duplicate events, conflicting events/captures, concurrent cross-product captures, wrong merchant/amount/currency, expiry, partial/full refund, reservation release, rollback, and authorized owner-only receipts.
