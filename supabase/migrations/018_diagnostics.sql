-- Block 24: bounded recovery, measured health, durable incidents and backup evidence.
begin;
create table fc_private.health_observations(
 component text primary key check(component in ('review_worker','learning_scheduler','private_storage','payment_reconciliation','maintenance')),
 status text not null check(status in ('ok','failed')),
 checked_at timestamptz not null default clock_timestamp()
);
create table fc_private.diagnostic_alerts(
 code text primary key check(code in ('worker_health','maintenance_health','storage_health','learning_health','payment_health','stale_jobs','orphan_reservations','inconsistent_reports','staged_assets','provider_failures','capacity_stale','refund_review','backup_evidence_missing','restore_evidence_missing')),
 severity text not null check(severity in ('warning','critical')),
 active boolean not null,
 affected bigint not null check(affected>=0),
 opened_at timestamptz not null,
 last_seen_at timestamptz not null,
 resolved_at timestamptz,
 acknowledged_at timestamptz,
 acknowledged_by uuid references auth.users(id),
 check(active=(resolved_at is null))
);
-- Record only independent verification evidence. No archive content, keys or paths.
create table fc_private.backup_evidence(
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('backup_verified','restore_verified')),
 manifest_sha256 text not null check(manifest_sha256 ~ '^[a-f0-9]{64}$'),
 evidence_ref text not null check(char_length(btrim(evidence_ref)) between 1 and 200),
 verified_at timestamptz not null,
 recorded_at timestamptz not null default clock_timestamp(),
 recorded_by uuid not null references auth.users(id),
 unique(kind,manifest_sha256,verified_at)
);
alter table fc_private.health_observations enable row level security;
alter table fc_private.diagnostic_alerts enable row level security;
alter table fc_private.backup_evidence enable row level security;
revoke all on fc_private.health_observations,fc_private.diagnostic_alerts,fc_private.backup_evidence from public,anon,authenticated,service_role;
create function public.fc_record_health(p_component text,p_status text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if p_component is null or p_component not in ('review_worker','learning_scheduler','private_storage','payment_reconciliation','maintenance') or p_status is null or p_status not in ('ok','failed') then raise exception 'invalid observation';end if;
 insert into fc_private.health_observations(component,status,checked_at) values(p_component,p_status,clock_timestamp())
 on conflict(component) do update set status=excluded.status,checked_at=excluded.checked_at;
 return true;
end $$;
-- Recover jobs without claiming a new job, publishing a result, or charging a credit.
-- Same job -> account lock order as publication/claim settlement. No live lease is touched.
create function public.fc_recover_jobs(p_limit int default 50) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j fc_private.core_jobs%rowtype; r public.reviews%rowtype; state text; requeued int:=0; failed int:=0; reconciled int:=0; manual_review int:=0; stamp timestamptz;
begin
 if p_limit is null or p_limit not between 1 and 50 then raise exception 'invalid recovery limit';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('fc.maintenance.recovery',0)) then return jsonb_build_object('requeued',0,'failed',0,'reconciled',0,'manual_review',0);end if;
 for j in select q.* from fc_private.core_jobs q
 where (q.status='running' and q.lease_until<=clock_timestamp())
 or (q.status='queued' and (q.attempts>=3 or (q.kind='review' and exists(select 1 from public.reviews x where x.id=q.review_id and (x.status in ('failed','completed') or (x.status='reserved' and x.created_at<=clock_timestamp()-interval '30 minutes'))))))
 order by q.created_at,q.id limit p_limit for update of q skip locked
 loop
 stamp:=clock_timestamp();
 if j.status='running' and j.lease_until>stamp then continue;end if;
 if j.kind='review' then
 perform 1 from public.accounts where id=j.account_id for update;
 select * into r from public.reviews where id=j.review_id and account_id=j.account_id for update;
 if not found then manual_review:=manual_review+1;continue;end if;
 if r.status='completed' then
 if exists(select 1 from public.review_results x join fc_private.report_issues i on i.review_id=x.review_id where x.review_id=r.id and i.release_id is not null and i.pdf_asset is not null and i.xlsx_asset is not null) then
 update fc_private.core_jobs set status='succeeded',lease_token=null,lease_until=null,finished_at=stamp,error_code=null where id=j.id;
 reconciled:=reconciled+1;
 else
 -- Preserve completed financial history; human reconciliation is required.
 update fc_private.core_jobs set status='failed',lease_token=null,lease_until=null,finished_at=stamp,error_code='invalid_result' where id=j.id;
 manual_review:=manual_review+1;
 end if;
 continue;
 end if;
 if r.status='failed' or r.created_at<=stamp-interval '30 minutes' or j.attempts>=3 then
 state:=public.finish_review(r.id,false);
 if state<>'failed' then manual_review:=manual_review+1;continue;end if;
 update fc_private.core_jobs set status='failed',lease_token=null,lease_until=null,finished_at=stamp,error_code='lease_lost' where id=j.id;
 failed:=failed+1;continue;
 end if;
 elsif j.attempts>=3 then
 update fc_private.core_jobs set status='failed',lease_token=null,lease_until=null,finished_at=stamp,error_code='lease_lost' where id=j.id;
 failed:=failed+1;continue;
 end if;
 if j.status='running' then
 update fc_private.core_jobs set status='queued',lease_token=null,lease_until=null,available_at=stamp+make_interval(secs=>30*j.attempts),error_code='lease_lost',finished_at=null where id=j.id;
 requeued:=requeued+1;
 end if;
 end loop;
 return jsonb_build_object('requeued',requeued,'failed',failed,'reconciled',reconciled,'manual_review',manual_review);
end $$;
-- Materialize current alert conditions. Never expose job IDs, customer data or provider secrets.
create function public.fc_refresh_diagnostics() returns boolean
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz:=clock_timestamp(); c record; n bigint;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('fc.maintenance.alerts',0)) then return false;end if;
 for c in
 select * from (
 select 'worker_health'::text code,'critical'::text severity,case when not exists(select 1 from fc_private.health_observations where component='review_worker' and status='ok' and checked_at>stamp-interval '15 minutes') then 1 else 0 end::bigint affected
 union all select 'maintenance_health','critical',case when not exists(select 1 from fc_private.health_observations where component='maintenance' and status='ok' and checked_at>stamp-interval '15 minutes') then 1 else 0 end
 union all select 'storage_health','critical',case when not exists(select 1 from fc_private.health_observations where component='private_storage' and status='ok' and checked_at>stamp-interval '15 minutes') then 1 else 0 end
 union all select 'learning_health','warning',case when exists(select 1 from fc_private.learning_policy where enabled) and not exists(select 1 from fc_private.health_observations where component='learning_scheduler' and status='ok' and checked_at>stamp-interval '15 minutes') then 1 else 0 end
 union all select 'payment_health','critical',case when exists(select 1 from fc_private.payment_providers where enabled) and not exists(select 1 from fc_private.health_observations where component='payment_reconciliation' and status='ok' and checked_at>stamp-interval '15 minutes') then 1 else 0 end
 union all select 'stale_jobs','warning',count(*) from fc_private.core_jobs where status='running' and lease_until<=stamp
 union all select 'orphan_reservations','warning',count(*) from public.reviews r where r.status='reserved' and r.created_at<=stamp-interval '30 minutes' and not exists(select 1 from fc_private.core_jobs j where j.review_id=r.id)
 union all select 'inconsistent_reports','critical',count(*) from public.reviews r where r.status='completed' and not exists(select 1 from public.review_results x join fc_private.report_issues i on i.review_id=x.review_id where x.review_id=r.id and i.release_id is not null and i.pdf_asset is not null and i.xlsx_asset is not null)
 union all select 'staged_assets','warning',count(*) from public.file_assets f where f.lifecycle='pending' and f.created_at<=stamp-interval '1 hour'
 union all select 'provider_failures','warning',count(*) from fc_private.provider_calls where reserved_at>stamp-interval '24 hours' and (status in ('failed','rate_limited') or (status='reserved' and reserved_at<=stamp-interval '60 seconds'))
 union all select 'capacity_stale','warning',count(*) from fc_private.learning_policy where enabled and (not free_capacity_confirmed or capacity_checked_at is null or capacity_checked_at<=stamp-interval '1 hour' or storage_used_bytes>=storage_ceiling_bytes or pg_database_size(current_database())>=database_ceiling_bytes)
 union all select 'refund_review','warning',count(*) from fc_private.payment_orders where status='refund_review'
 union all select 'backup_evidence_missing','critical',case when not exists(select 1 from fc_private.backup_evidence where kind='backup_verified' and verified_at>stamp-interval '24 hours') then 1 else 0 end
 union all select 'restore_evidence_missing','warning',case when not exists(select 1 from fc_private.backup_evidence where kind='restore_verified' and verified_at>stamp-interval '30 days') then 1 else 0 end
 ) x
 loop
 if c.affected>0 then
 insert into fc_private.diagnostic_alerts(code,severity,active,affected,opened_at,last_seen_at)
 values(c.code,c.severity,true,c.affected,stamp,stamp)
 on conflict(code) do update set severity=excluded.severity,active=true,affected=excluded.affected,
 opened_at=case when fc_private.diagnostic_alerts.active then fc_private.diagnostic_alerts.opened_at else excluded.opened_at end,
 acknowledged_at=case when fc_private.diagnostic_alerts.active then fc_private.diagnostic_alerts.acknowledged_at else null end,
 acknowledged_by=case when fc_private.diagnostic_alerts.active then fc_private.diagnostic_alerts.acknowledged_by else null end,
 last_seen_at=stamp,resolved_at=null;
 else
 update fc_private.diagnostic_alerts set active=false,affected=0,resolved_at=stamp,last_seen_at=stamp where code=c.code and active;
 end if;
 end loop;
 return true;
end $$;
create function public.fc_diagnostic_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz:=clock_timestamp();
begin
 if not exists(select 1 from public.fc_staff_access() s where s.role='control_admin') then raise exception 'control access denied' using errcode='42501';end if;
 return jsonb_build_object('as_of',stamp,'components',(select jsonb_agg(jsonb_build_object('component',v.component,'checked_at',h.checked_at,'state',case when h.component is null then 'unknown' when h.checked_at<=stamp-interval '15 minutes' then 'stale' else h.status end) order by v.component) from (values('review_worker'),('learning_scheduler'),('private_storage'),('payment_reconciliation'),('maintenance'))v(component) left join fc_private.health_observations h on h.component=v.component),
 'alerts',coalesce((select jsonb_agg(jsonb_build_object('code',a.code,'severity',a.severity,'active',a.active,'affected',a.affected,'opened_at',a.opened_at,'last_seen_at',a.last_seen_at,'resolved_at',a.resolved_at,'acknowledged_at',a.acknowledged_at) order by a.active desc,a.severity,a.code) from fc_private.diagnostic_alerts a),'[]'::jsonb),
 'backup_verified_at',(select max(verified_at) from fc_private.backup_evidence where kind='backup_verified'),
 'restore_verified_at',(select max(verified_at) from fc_private.backup_evidence where kind='restore_verified'));
end $$;
create function public.fc_ack_diagnostic(p_code text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.fc_staff_access() s where s.role='control_admin') then raise exception 'control access denied' using errcode='42501';end if;
 update fc_private.diagnostic_alerts set acknowledged_at=clock_timestamp(),acknowledged_by=auth.uid() where code=p_code and active and acknowledged_at is null;
 if not found then return false;end if;
 insert into fc_private.audit_events(actor_id,event_code,outcome) values(auth.uid(),'diagnostic.ack.'||p_code,'success');
 return true;
end $$;
-- Security operator attests to separately verified artifact/isolated restoration.
create function public.fc_record_backup_evidence(p_kind text,p_hash text,p_ref text,p_verified_at timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare i uuid;
begin
 if not exists(select 1 from public.fc_staff_access() s where s.role='security_admin') then raise exception 'security access denied' using errcode='42501';end if;
 if p_verified_at is null or p_verified_at>clock_timestamp() or p_kind is null or p_kind not in ('backup_verified','restore_verified') then raise exception 'invalid evidence';end if;
 if p_kind='restore_verified' and not exists(select 1 from fc_private.backup_evidence where kind='backup_verified' and manifest_sha256=p_hash and verified_at<=p_verified_at) then raise exception 'verified backup evidence required';end if;
 insert into fc_private.backup_evidence(kind,manifest_sha256,evidence_ref,verified_at,recorded_by) values(p_kind,p_hash,p_ref,p_verified_at,auth.uid()) returning id into i;
 insert into fc_private.audit_events(actor_id,event_code,outcome,request_id) values(auth.uid(),'backup.evidence.'||p_kind,'success',i);
 return i;
end $$;
revoke all on function public.fc_record_health(text,text),public.fc_recover_jobs(int),public.fc_refresh_diagnostics(),public.fc_diagnostic_snapshot(),public.fc_ack_diagnostic(text),public.fc_record_backup_evidence(text,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.fc_record_health(text,text),public.fc_recover_jobs(int),public.fc_refresh_diagnostics() to service_role;
grant execute on function public.fc_diagnostic_snapshot(),public.fc_ack_diagnostic(text),public.fc_record_backup_evidence(text,text,text,timestamptz) to authenticated;
commit;
