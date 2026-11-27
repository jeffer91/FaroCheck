-- Apply 001–007 only to dedicated project. Read-only structure tests.
select not enabled and not free_capacity_confirmed as disabled_initially from fc_private.learning_policy where singleton;
select count(*)=10 as ten_topics from fc_private.learning_topics;
select count(*)=5 and bool_and(relrowsecurity) as private_learning_tables from pg_class where oid in ('fc_private.learning_policy'::regclass,'fc_private.learning_topics'::regclass,'fc_private.learning_candidates'::regclass,'fc_private.learning_candidate_topics'::regclass,'fc_private.learning_runs'::regclass);
select not has_table_privilege('service_role','fc_private.learning_candidates','UPDATE') and not has_table_privilege('authenticated','fc_private.learning_candidates','SELECT') as approvals_operator_only;
select not has_function_privilege('anon','public.fc_learning_schedule()','EXECUTE') and not has_function_privilege('authenticated','public.fc_learning_ingest(uuid,uuid,uuid,text)','EXECUTE') as client_denied;
-- See docs/BLOQUE-10.md for functional, concurrency, storage and rights tests.
