-- Block 22: aggregate technology dashboard and fail-closed operational pauses.
begin;
create function public.fc_control_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz:=clock_timestamp(); lp fc_private.learning_policy%rowtype;
begin
 if not exists(select 1 from public.fc_staff_access() s where s.role='control_admin') then raise exception 'control access denied' using errcode='42501';end if;
 select * into lp from fc_private.learning_policy where singleton;
 return jsonb_build_object(
 'as_of',stamp,
 'budget',jsonb_build_object('initial_usd',0,'paid_allowed',false,'actual_cost_usd',null),
 'memory',jsonb_build_object(
 'global_documents',(select count(*) from fc_private.memory_documents d where d.active and d.scope='global'),
 'institution_documents',(select count(*) from fc_private.memory_documents d where d.active and d.scope='institution'),
 'new_global_24h',(select count(*) from fc_private.memory_documents d where d.active and d.scope='global' and d.created_at>stamp-interval '24 hours'),
 'chunks',(select count(*) from fc_private.memory_chunks c join fc_private.memory_documents d on d.id=c.document_id where d.active),
 'vectors',(select count(*) from fc_private.semantic_vectors v join fc_private.memory_documents d on d.id=v.document_id where d.active)),
 'languages',coalesce((select jsonb_agg(to_jsonb(x) order by x.language) from (select d.language,count(*) count from fc_private.memory_documents d where d.active and d.scope='global' group by d.language) x),'[]'::jsonb),
 'topics',coalesce((select jsonb_agg(to_jsonb(x) order by x.count desc,x.topic) from (select t.topic,count(*) count from fc_private.memory_documents d cross join lateral unnest(d.topics) t(topic) where d.active and d.scope='global' group by t.topic order by count(*) desc,t.topic limit 50) x),'[]'::jsonb),
 'sources',coalesce((select jsonb_agg(to_jsonb(x) order by x.discovered_at desc) from (select c.title,c.provider,c.state,c.discovered_at from fc_private.learning_candidates c order by c.discovered_at desc,c.id limit 30) x),'[]'::jsonb),
 'providers',coalesce((select jsonb_agg(jsonb_build_object('provider',p.provider,'enabled',p.enabled,'eligible',p.enabled and p.free_only_confirmed and coalesce(p.terms_checked_at between stamp-interval '30 days' and stamp,false) and (p.blocked_until is null or p.blocked_until<=stamp),'daily_cap',p.daily_cap,'calls',c.calls,'failed',c.failed,'blocked_until',p.blocked_until,'min_interval_seconds',p.min_interval_seconds) order by p.provider)
 from fc_private.provider_policy p cross join lateral(select count(*) calls,count(*) filter(where q.status in ('failed','rate_limited')) failed from fc_private.provider_calls q where q.provider=p.provider and q.reserved_at>stamp-interval '24 hours') c),'[]'::jsonb),
 'storage',jsonb_build_object('database_bytes',pg_database_size(current_database()),'registered_bytes',(select coalesce(sum(f.size_bytes),0) from public.file_assets f where f.lifecycle in ('pending','available','deletion_pending'))),
 'learning',jsonb_build_object('enabled',lp.enabled,'capacity_fresh',lp.free_capacity_confirmed and coalesce(lp.capacity_checked_at between stamp-interval '1 hour' and stamp,false),'measured_bytes',lp.storage_used_bytes,'capacity_checked_at',lp.capacity_checked_at,'storage_ceiling_bytes',lp.storage_ceiling_bytes,'database_ceiling_bytes',lp.database_ceiling_bytes,'interval_minutes',lp.interval_minutes,'daily_jobs',lp.daily_jobs,'next_due',lp.next_due,'jobs_24h',(select count(*) from fc_private.core_jobs where kind='learning' and created_at>stamp-interval '24 hours'),'indexed_24h',(select coalesce(sum(processed),0) from fc_private.learning_runs where created_at>stamp-interval '24 hours')),
 'jobs',coalesce((select jsonb_agg(to_jsonb(x) order by x.kind,x.status) from (select j.kind,j.status,count(*) count from fc_private.core_jobs j where j.status in ('queued','running') or j.created_at>stamp-interval '24 hours' group by j.kind,j.status) x),'[]'::jsonb),
 'models',jsonb_build_object('semantic_enabled',(select count(*) from fc_private.semantic_models where enabled),'release_enabled',exists(select 1 from fc_private.report_releases where enabled),'accuracy',null)
 );
end $$;
-- Pausing does not activate paid resources, change quotas upward, approve models or grant staff roles.
create function public.fc_control_pause(p_target text,p_provider text default null) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.fc_staff_access() s where s.role='control_admin') then raise exception 'control access denied' using errcode='42501';end if;
 if p_target='provider' and p_provider in ('crossref','openalex','europepmc') then
 update fc_private.provider_policy set enabled=false where provider=p_provider;
 elsif p_target='learning' and p_provider is null then
 update fc_private.learning_policy set enabled=false where singleton;
 elsif p_target='publication' and p_provider is null then
 update fc_private.report_releases set enabled=false where enabled;
 else raise exception 'invalid pause target';end if;
 insert into fc_private.audit_events(actor_id,event_code,outcome) values(auth.uid(),'control.pause.'||p_target||case when p_provider is null then '' else '.'||p_provider end,'success');
 return true;
end $$;
revoke all on function public.fc_control_snapshot(),public.fc_control_pause(text,text) from public,anon,authenticated,service_role;
grant execute on function public.fc_control_snapshot(),public.fc_control_pause(text,text) to authenticated;
commit;
