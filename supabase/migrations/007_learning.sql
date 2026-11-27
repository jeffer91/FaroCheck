-- Block 10: scheduled learning and rights-gated ingestion. Dedicated FaroCheck database only.
begin;
create table fc_private.learning_policy(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 free_capacity_confirmed boolean not null default false,
 capacity_checked_at timestamptz,
 storage_used_bytes bigint check(storage_used_bytes>=0),
 storage_ceiling_bytes bigint not null default 52428800 check(storage_ceiling_bytes between 1 and 524288000),
 database_ceiling_bytes bigint not null default 104857600 check(database_ceiling_bytes between 1 and 524288000),
 interval_minutes int not null default 360 check(interval_minutes between 60 and 1440),
 daily_jobs int not null default 4 check(daily_jobs between 1 and 12),
 next_due timestamptz not null default now(),
 check(not enabled or (free_capacity_confirmed and capacity_checked_at is not null and storage_used_bytes is not null))
);
insert into fc_private.learning_policy(singleton) values(true);
create table fc_private.learning_topics(
 topic text primary key,
 enabled boolean not null default true,
 last_scheduled timestamptz
);
insert into fc_private.learning_topics(topic) values
 ('education'),('health'),('engineering'),('computing'),('business'),('social_sciences'),('law'),('natural_sciences'),('environment'),('humanities');
create table fc_private.learning_candidates(
 id uuid primary key default gen_random_uuid(),
 source_key text not null unique check(char_length(source_key) between 1 and 300),
 provider text not null references fc_private.provider_policy(provider),
 provider_id text not null check(char_length(provider_id) between 1 and 255),
 title text not null check(char_length(title) between 1 and 2000),
 source_url text not null check(char_length(source_url)<=2048 and source_url like 'https://%'),
 doi text,
 state text not null default 'discovered' check(state in ('discovered','approved','indexed','rejected','revoked')),
 asset_id uuid unique references public.file_assets(id),
 license_code text check(license_code in ('CC0-1.0','CC-BY-4.0','PUBLIC-DOMAIN')),
 evidence_url text,
 approval_ref text,
 approved_at timestamptz,
 document_id uuid references fc_private.memory_documents(id),
 discovered_at timestamptz not null default now(),
 check(state not in ('approved','indexed') or (asset_id is not null and license_code is not null and evidence_url is not null and char_length(evidence_url)<=2048 and evidence_url like 'https://%' and approval_ref is not null and char_length(btrim(approval_ref)) between 1 and 300 and approved_at is not null)),
 check(state<>'indexed' or document_id is not null)
);
create table fc_private.learning_candidate_topics(
 candidate_id uuid not null references fc_private.learning_candidates(id) on delete cascade,
 topic text not null references fc_private.learning_topics(topic),
 primary key(candidate_id,topic)
);
create table fc_private.learning_runs(
 job_id uuid not null references fc_private.core_jobs(id),
 attempt int not null check(attempt between 1 and 3),
 topic text not null references fc_private.learning_topics(topic),
 discovered int not null check(discovered between 0 and 60),
 registered int not null check(registered between 0 and discovered),
 processed int not null check(processed between 0 and 5),
 successful_providers int not null check(successful_providers between 0 and 3),
 created_at timestamptz not null default now(),
 primary key(job_id,attempt)
);
create index fc_learning_candidate_state on fc_private.learning_candidates(state,discovered_at);
create index fc_learning_runs_topic on fc_private.learning_runs(topic,created_at desc);
alter table fc_private.learning_policy enable row level security;
alter table fc_private.learning_topics enable row level security;
alter table fc_private.learning_candidates enable row level security;
alter table fc_private.learning_candidate_topics enable row level security;
alter table fc_private.learning_runs enable row level security;
revoke all on fc_private.learning_policy,fc_private.learning_topics,fc_private.learning_candidates,fc_private.learning_candidate_topics,fc_private.learning_runs from public,anon,authenticated,service_role;
-- Capacity is fail-closed; operator must refresh a measured storage snapshot and verify zero-cost plan.
-- Database size measured live; conservative headroom for bounded transactions, not a billing guarantee.
create function fc_private.learning_capacity_ok() returns boolean language sql volatile security definer set search_path='' as $$
 select exists(select 1 from fc_private.learning_policy p where p.singleton and p.enabled and p.free_capacity_confirmed
 and p.capacity_checked_at between clock_timestamp()-interval '1 hour' and clock_timestamp()
 and p.storage_used_bytes+2097152<=p.storage_ceiling_bytes
 and pg_database_size(current_database())+2097152<=p.database_ceiling_bytes)
$$;
revoke all on function fc_private.learning_capacity_ok() from public,anon,authenticated,service_role;
-- Invoke from future scheduler. One unfinished learning job at a time; reviews always win.
create function public.fc_learning_schedule() returns uuid language plpgsql security definer set search_path='' as $$
declare p fc_private.learning_policy%rowtype; target text; job uuid; stamp timestamptz;
begin
 select * into p from fc_private.learning_policy where singleton for update;
 stamp:=clock_timestamp();
 if not fc_private.learning_capacity_ok() or p.next_due>stamp then return null;end if;
 if exists(select 1 from fc_private.core_jobs where status in ('queued','running')) then return null;end if;
 if (select count(*) from fc_private.core_jobs where kind='learning' and created_at>stamp-interval '24 hours')>=p.daily_jobs then return null;end if;
 if not exists(select 1 from fc_private.provider_policy where enabled and free_only_confirmed and terms_checked_at>=stamp-interval '30 days')
 and not exists(select 1 from fc_private.learning_candidates where state='approved') then return null;end if;
 select t.topic into target from fc_private.learning_topics t where t.enabled
 order by t.last_scheduled asc nulls first,t.topic limit 1;
 if target is null then return null;end if;
 job:=public.fc_enqueue_learning(target,gen_random_uuid());
 update fc_private.learning_topics set last_scheduled=stamp where topic=target;
 update fc_private.learning_policy set next_due=stamp+make_interval(mins=>p.interval_minutes) where singleton;
 return job;
end $$;
-- Lock job for transactional lease fencing. Recheck capacity and review backlog before side effects.
create function public.fc_learning_guard(p_job uuid,p_token uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare j fc_private.core_jobs%rowtype;
begin
 select * into j from fc_private.core_jobs where id=p_job for update;
 if not found or j.kind<>'learning' or j.status<>'running' or p_token is null or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp()
 or not exists(select 1 from fc_private.learning_topics where topic=j.topic and enabled) then return false;end if;
 perform 1 from fc_private.learning_policy where singleton for update;
 return fc_private.learning_capacity_ok() and not exists(select 1 from fc_private.core_jobs where kind='review' and status in ('queued','running'));
end $$;
create function public.fc_learning_candidates(p_job uuid,p_token uuid,p_rows jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare item jsonb; candidate uuid; topic_key text; inserted int:=0;
begin
 if not public.fc_learning_guard(p_job,p_token) then raise exception 'learning blocked';end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'invalid candidate batch';end if;
 if jsonb_array_length(p_rows)>60 then raise exception 'candidate limit';end if;
 select topic into topic_key from fc_private.core_jobs where id=p_job;
 for item in select value from jsonb_array_elements(p_rows) loop
 if jsonb_typeof(item)<>'object' or item->>'key' is null or item->>'provider' not in ('crossref','openalex','europepmc')
 or item->>'provider_id' is null or item->>'title' is null or item->>'url' is null
 or item->>'url' !~ '^https://(doi\.org/10\.|openalex\.org/W[0-9]+$|europepmc\.org/article/)' then raise exception 'invalid metadata';end if;
 if item->>'key' is distinct from (case when item->>'doi' is not null then 'doi:'||(item->>'doi') else (item->>'provider')||':'||(item->>'provider_id') end) then raise exception 'invalid identity';end if;
 candidate:=null;
 insert into fc_private.learning_candidates(source_key,provider,provider_id,title,source_url,doi)
 values(item->>'key',item->>'provider',item->>'provider_id',item->>'title',item->>'url',item->>'doi')
 on conflict(source_key) do nothing returning id into candidate;
 if candidate is null then select id into candidate from fc_private.learning_candidates where source_key=item->>'key';
 else inserted:=inserted+1;end if;
 insert into fc_private.learning_candidate_topics(candidate_id,topic) values(candidate,topic_key) on conflict do nothing;
 end loop;
 return inserted;
end $$;
-- Approval is an operator-only decision after checking source-specific commercial reuse rights.
-- No client or worker RPC can grant approval. Staged original must match the approved source.
create function public.fc_learning_approved(p_job uuid,p_token uuid,p_limit int default 5)
returns table(id uuid,asset_id uuid) language plpgsql security definer set search_path='' as $$
begin
 if not public.fc_learning_guard(p_job,p_token) then raise exception 'learning blocked';end if;
 if p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid limit';end if;
 return query select c.id,c.asset_id from fc_private.learning_candidates c
 join fc_private.learning_candidate_topics t on t.candidate_id=c.id
 join fc_private.core_jobs j on j.id=p_job and j.topic=t.topic
 join public.file_assets a on a.id=c.asset_id
 where c.state='approved' and c.approved_at<=clock_timestamp() and a.bucket_id='fc-global-sources'
 and a.account_id is null and a.lifecycle='available' and (a.expires_at is null or a.expires_at>clock_timestamp())
 order by c.approved_at,c.id limit p_limit;
end $$;
create function public.fc_learning_ingest(p_job uuid,p_token uuid,p_candidate uuid,p_text text) returns uuid
language plpgsql security definer set search_path='' as $$
declare c fc_private.learning_candidates%rowtype; a public.file_assets%rowtype; doc uuid; topic_key text; lang text:='und';
begin
 if not public.fc_learning_guard(p_job,p_token) then raise exception 'learning blocked';end if;
 select topic into topic_key from fc_private.core_jobs where id=p_job;
 select x.* into c from fc_private.learning_candidates x join fc_private.learning_candidate_topics t on t.candidate_id=x.id
 where x.id=p_candidate and t.topic=topic_key for update of x;
 if not found or c.state not in ('approved','indexed') then raise exception 'source not approved';end if;
 select * into a from public.file_assets where id=c.asset_id for update;
 if not found or a.bucket_id<>'fc-global-sources' or a.account_id is not null or a.lifecycle<>'available'
 or (a.expires_at is not null and a.expires_at<=clock_timestamp()) or a.source_url is distinct from c.source_url
 or a.reuse_rights is distinct from c.license_code or c.approved_at>clock_timestamp() then raise exception 'asset rights mismatch';end if;
 if c.state='indexed' then
 if exists(select 1 from fc_private.memory_documents where id=c.document_id and active) then return c.document_id;end if;
 raise exception 'indexed source inactive';end if;
 if p_text is null or octet_length(p_text)>1000000 then raise exception 'text limit';end if;
 -- Text must be produced by a trusted extractor of the exact staged asset (block 11).
 doc:=public.fc_memory_ingest(a.id,'global',null,c.approval_ref,left(c.title,500),lang,array[topic_key],p_text);
 update fc_private.learning_candidates set state='indexed',document_id=doc where id=c.id;
 return doc;
end $$;
create function public.fc_learning_complete(p_job uuid,p_token uuid,p_discovered int,p_registered int,p_processed int,p_providers int) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not public.fc_learning_guard(p_job,p_token) then return false;end if;
 insert into fc_private.learning_runs(job_id,attempt,topic,discovered,registered,processed,successful_providers)
 select id,attempts,topic,p_discovered,p_registered,p_processed,p_providers from fc_private.core_jobs where id=p_job
 on conflict(job_id,attempt) do nothing;
 return true;
end $$;
revoke all on function public.fc_learning_schedule(),public.fc_learning_guard(uuid,uuid),public.fc_learning_candidates(uuid,uuid,jsonb),public.fc_learning_approved(uuid,uuid,int),public.fc_learning_ingest(uuid,uuid,uuid,text),public.fc_learning_complete(uuid,uuid,int,int,int,int) from public,anon,authenticated;
grant execute on function public.fc_learning_schedule(),public.fc_learning_guard(uuid,uuid),public.fc_learning_candidates(uuid,uuid,jsonb),public.fc_learning_approved(uuid,uuid,int),public.fc_learning_ingest(uuid,uuid,uuid,text),public.fc_learning_complete(uuid,uuid,int,int,int,int) to service_role;
commit;
