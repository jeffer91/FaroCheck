select not has_function_privilege('authenticated','public.fc_recover_jobs(int)','EXECUTE') and has_function_privilege('service_role','public.fc_recover_jobs(int)','EXECUTE') as recovery_service_only;
select not has_function_privilege('anon','public.fc_diagnostic_snapshot()','EXECUTE') and has_function_privilege('authenticated','public.fc_diagnostic_snapshot()','EXECUTE') as authenticated_snapshot;
select count(*)=0 as no_fabricated_backup from fc_private.backup_evidence;
select count(*)=0 as no_fabricated_health from fc_private.health_observations;
-- Integration matrix: live lease untouched, expired lease requeued, attempts exhausted,
-- completed report reconciled without duplicate credit, incomplete publication alerts,
-- concurrent workers, rollback, orphan reserve expires without new job, active/resolved/reopened alert,
-- ack requires control MFA, backup evidence requires security MFA, no customer details exposed.
