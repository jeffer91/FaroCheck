-- Block 09: durable provider reservations; no paid routes, all disabled until reviewed.
begin;
create table fc_private.provider_policy(
 provider text primary key check(provider in ('crossref','openalex','europepmc')),
 enabled boolean not null default false,
 free_only_confirmed boolean not null default false,
 terms_checked_at timestamptz,
 approval_ref text,
 daily_cap int not null check(daily_cap between 1 and 100),
 min_interval_seconds int not null check(min_interval_seconds between 5 and 3600),
 blocked_until timestamptz,
 last_reserved_at timestamptz,
 check(not enabled or (free_only_confirmed and terms_checked_at is not null and approval_ref is not null and length(trim(approval_ref))>0))
);
insert into fc_private.provider_policy(provider,daily_cap,min_interval_seconds) values ('crossref',100,5),('openalex',100,5),('europepmc',100,5);
create table fc_private.provider_calls(
 token uuid primary key default gen_random_uuid(),
 provider text not null references fc_private.provider_policy(provider),
 purpose text not null check(purpose in ('review','learning')),
 reserved_at timestamptz not null default clock_timestamp(),
 status text not null default 'reserved' check(status in ('reserved','success','failed','rate_limited')),
 result_count int check(result_count between 0 and 20),
 recorded_at timestamptz
);
create index fc_provider_call_window on fc_private.provider_calls(provider,reserved_at);
alter table fc_private.provider_policy enable row level security;
alter table fc_private.provider_calls enable row level security;
revoke all on fc_private.provider_policy,fc_private.provider_calls from public,anon,authenticated,service_role;
-- Every call consumes a local allowance even if HTTP fails or worker crashes. No refund/retry loophole.
create function public.fc_provider_reserve(p_provider text,p_purpose text) returns table(allowed boolean,token uuid)
language plpgsql security definer set search_path='' as $$
declare p fc_private.provider_policy%rowtype; n bigint; t uuid; stamp timestamptz;
begin
 if p_purpose is null or p_purpose not in ('review','learning') then raise exception 'invalid purpose';end if;
 select * into p from fc_private.provider_policy where provider=p_provider for update;
 stamp:=clock_timestamp();
 if not found or not p.enabled or not p.free_only_confirmed or p.terms_checked_at is null or p.terms_checked_at<stamp-interval '30 days' or p.terms_checked_at>stamp
 or (p.blocked_until is not null and p.blocked_until>stamp) or (p.last_reserved_at is not null and p.last_reserved_at>stamp-make_interval(secs=>p.min_interval_seconds)) then
 return query select false,null::uuid;return;end if;
 -- Reserve the last 25% of the daily allowance for review jobs.
 select count(*) into n from fc_private.provider_calls c where c.provider=p_provider and c.reserved_at>stamp-interval '24 hours';
 if n>=p.daily_cap or (p_purpose='learning' and n>=floor(p.daily_cap*0.75)) then return query select false,null::uuid;return;end if;
 -- Prevent concurrent outstanding network calls for each provider. Expired call is still counted.
 if exists(select 1 from fc_private.provider_calls c where c.provider=p_provider and c.status='reserved' and c.reserved_at>stamp-interval '60 seconds') then return query select false,null::uuid;return;end if;
 insert into fc_private.provider_calls(provider,purpose,reserved_at) values(p_provider,p_purpose,stamp) returning fc_private.provider_calls.token into t;
 update fc_private.provider_policy set last_reserved_at=stamp where provider=p_provider;
 return query select true,t;
end $$;
create function public.fc_provider_record(p_token uuid,p_status text,p_count int,p_retry_after int default 0) returns boolean
language plpgsql security definer set search_path='' as $$
declare pid text; changed uuid;
begin
 if p_status is null or p_status not in ('success','failed','rate_limited') or p_count is null or p_count not between 0 and 20 or p_retry_after is null or p_retry_after not between 0 and 86400 then raise exception 'invalid outcome';end if;
 select provider into pid from fc_private.provider_calls where token=p_token;
 if not found then return false;end if;
 perform 1 from fc_private.provider_policy where provider=pid for update;
 update fc_private.provider_calls set status=p_status,result_count=p_count,recorded_at=clock_timestamp() where token=p_token and status='reserved' returning token into changed;
 if changed is null then return false;end if;
 if p_status='rate_limited' then update fc_private.provider_policy set blocked_until=greatest(coalesce(blocked_until,clock_timestamp()),clock_timestamp()+make_interval(secs=>greatest(300,p_retry_after))) where provider=pid;end if;
 return true;
end $$;
revoke all on function public.fc_provider_reserve(text,text),public.fc_provider_record(uuid,text,int,int) from public,anon,authenticated;
grant execute on function public.fc_provider_reserve(text,text),public.fc_provider_record(uuid,text,int,int) to service_role;
commit;
