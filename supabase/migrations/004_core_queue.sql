-- Block 06. Durable queue foundation. Apply only after 001–003 in dedicated FaroCheck.
begin;
create table fc_private.core_jobs(
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('review','learning')),
 review_id uuid unique,
 account_id uuid,
 topic text,
 request_id uuid,
 status text not null default 'queued' check(status in ('queued','running','succeeded','failed')),
 attempts int not null default 0 check(attempts between 0 and 3),
 available_at timestamptz not null default now(),
 lease_token uuid,
 lease_until timestamptz,
 error_code text check(error_code in ('dependency_unavailable','quota_exhausted','transient_failure','invalid_input','policy_denied','invalid_result','lease_lost','internal_error')),
 created_at timestamptz not null default now(),
 finished_at timestamptz,
 foreign key(review_id,account_id) references public.reviews(id,account_id),
 check((kind='review' and review_id is not null and account_id is not null and topic is null and request_id is null) or
 (kind='learning' and review_id is null and account_id is null and topic is not null and request_id is not null)),
 check((status='running' and lease_token is not null and lease_until is not null) or (status<>'running' and lease_token is null and lease_until is null)),
 check((status in ('succeeded','failed'))=(finished_at is not null))
);
create unique index fc_learning_request on fc_private.core_jobs(request_id) where kind='learning';
create index fc_jobs_ready on fc_private.core_jobs(status,available_at,created_at);
alter table fc_private.core_jobs enable row level security;
revoke all on fc_private.core_jobs from public,anon,authenticated,service_role;

-- Review must already be reserved by authorized service. Replays return the same job.
create function public.fc_enqueue_review(p_review uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.reviews%rowtype; j uuid;
begin
 select * into r from public.reviews where id=p_review;
 if not found then raise exception 'review unavailable';end if;
 select id into j from fc_private.core_jobs where review_id=p_review;
 if found then return j;end if;
 if r.status<>'reserved' or r.created_at<=clock_timestamp()-interval '30 minutes' then raise exception 'reservation unavailable';end if;
 insert into fc_private.core_jobs(kind,review_id,account_id) values('review',r.id,r.account_id)
 on conflict(review_id) do nothing;
 select id into j from fc_private.core_jobs where review_id=p_review;
 return j;
end $$;
-- Autonomous ingestion targets are public taxonomy keys, not text from customer documents.
create function public.fc_enqueue_learning(p_topic text,p_request uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare j fc_private.core_jobs%rowtype;
begin
 if p_request is null or p_topic is null or p_topic !~ '^[a-z0-9][a-z0-9_-]{0,79}$' then raise exception 'invalid learning target';end if;
 insert into fc_private.core_jobs(kind,topic,request_id) values('learning',p_topic,p_request)
 on conflict(request_id) where kind='learning' do nothing;
 select * into j from fc_private.core_jobs where kind='learning' and request_id=p_request;
 if j.topic<>p_topic then raise exception 'idempotency conflict';end if;
 return j.id;
end $$;
-- Claim one job. Recover expired leases, cap attempts, and prefer queued customer reviews.
-- A running learner is not preempted; scheduler must reserve capacity for reviews.
create function public.fc_claim_job() returns setof fc_private.core_jobs language plpgsql security definer set search_path='' as $$
declare j fc_private.core_jobs%rowtype; stale record;
begin
 for stale in select q.id,q.review_id from fc_private.core_jobs q
 where (q.status='running' and q.lease_until<=clock_timestamp() and q.attempts>=3)
 or (q.kind='review' and q.status in ('queued','running') and exists(
 select 1 from public.reviews r where r.id=q.review_id and (r.status='failed' or (r.status='reserved' and r.created_at<=clock_timestamp()-interval '30 minutes'))))
 order by q.created_at limit 50 for update of q skip locked
 loop
 if stale.review_id is not null and public.finish_review(stale.review_id,false)='completed' and exists(select 1 from public.review_results x where x.review_id=stale.review_id) then
 update fc_private.core_jobs set status='succeeded',lease_token=null,lease_until=null,finished_at=clock_timestamp(),error_code=null where id=stale.id;
 else
 update fc_private.core_jobs set status='failed',lease_token=null,lease_until=null,finished_at=clock_timestamp(),error_code='lease_lost' where id=stale.id;
 end if;
 end loop;
 select * into j from fc_private.core_jobs q
 where ((q.status='queued' and q.available_at<=clock_timestamp()) or (q.status='running' and q.lease_until<=clock_timestamp()))
 and q.attempts<3
 and (q.kind='learning' or exists(select 1 from public.reviews r where r.id=q.review_id and (r.status='completed' or (r.status='reserved' and r.created_at>clock_timestamp()-interval '30 minutes'))))
 order by case when q.kind='review' then 0 else 1 end,q.available_at,q.created_at,q.id
 limit 1 for update of q skip locked;
 if not found then return;end if;
 update fc_private.core_jobs set status='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '5 minutes',error_code=null where id=j.id returning * into j;
 return next j;
end $$;
-- Lease fencing for queue state. Future publication must also check the lease atomically
-- with durable report/result/credit commit; adapters cannot use this RPC as authorization by itself.
create function public.fc_settle_job(p_job uuid,p_token uuid,p_success boolean,p_retryable boolean,p_code text) returns text language plpgsql security definer set search_path='' as $$
declare j fc_private.core_jobs%rowtype; outcome text; rstatus text;
begin
 select * into j from fc_private.core_jobs where id=p_job for update;
 if not found or j.status<>'running' or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp() then return 'lease_lost';end if;
 if p_success is null or p_retryable is null then raise exception 'invalid settlement';end if;
 if j.kind='review' then
 select r.status into rstatus from public.reviews r where r.id=j.review_id;
 if rstatus='completed' and exists(select 1 from public.review_results x where x.review_id=j.review_id) then
 -- A previous worker may have committed results before crashing; reconcile instead of double charging.
 p_success:=true;
 elsif p_success then raise exception 'review not committed';end if;
 end if;
 if p_success then outcome:='succeeded';p_code:=null;
 elsif p_retryable and j.attempts<3 and (j.kind='learning' or rstatus='reserved') then outcome:='queued';
 else outcome:='failed';
 end if;
 if not p_success and (p_code is null or p_code not in ('dependency_unavailable','quota_exhausted','transient_failure','invalid_input','policy_denied','invalid_result','lease_lost','internal_error')) then p_code:='internal_error';end if;
 if outcome='failed' and j.kind='review' then
 rstatus:=public.finish_review(j.review_id,false);
 if rstatus='completed' and exists(select 1 from public.review_results x where x.review_id=j.review_id) then outcome:='succeeded';p_code:=null;end if;
 end if;
 update fc_private.core_jobs set status=outcome,lease_token=null,lease_until=null,error_code=p_code,
 available_at=case when outcome='queued' then clock_timestamp()+make_interval(secs=>30*j.attempts) else available_at end,
 finished_at=case when outcome in ('succeeded','failed') then clock_timestamp() else null end
 where id=j.id;
 return outcome;
end $$;
revoke all on function public.fc_enqueue_review(uuid),public.fc_enqueue_learning(text,uuid),public.fc_claim_job(),public.fc_settle_job(uuid,uuid,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.fc_enqueue_review(uuid),public.fc_enqueue_learning(text,uuid),public.fc_claim_job(),public.fc_settle_job(uuid,uuid,boolean,boolean,text) to service_role;
commit;
