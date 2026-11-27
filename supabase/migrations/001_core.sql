-- FaroCheck initial schema. Apply to a dedicated Supabase project only.
begin;
create table public.accounts (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 kind text not null check(kind in ('personal','institution')),
 owner_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create unique index one_personal_account on public.accounts(owner_id) where kind='personal';
create table public.memberships(
 account_id uuid not null references public.accounts(id),
 user_id uuid not null references auth.users(id),
 role text not null check(role in ('admin','reviewer')),
 primary key(account_id,user_id)
);
create table public.licenses(
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 term_months int not null check(term_months in (6,12)),
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at>starts_at),
 revoked_at timestamptz
);
create table public.credit_grants(
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 kind text not null check(kind in ('free','purchase','monthly','institution')),
 period_key text,
 license_id uuid references public.licenses(id),
 quantity int not null check(quantity>0),
 starts_at timestamptz not null,
 ends_at timestamptz,
 check(ends_at is null or ends_at>starts_at),
 check((kind='institution')=(license_id is not null)),
 check(kind<>'free' or (quantity=2 and period_key is not null and ends_at is not null))
);
create unique index free_month_unique on public.credit_grants(account_id,period_key) where kind='free';
create table public.reviews(
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 user_id uuid not null references auth.users(id),
 grant_id uuid not null references public.credit_grants(id),
 request_id uuid not null,
 status text not null default 'reserved' check(status in ('reserved','completed','failed')),
 created_at timestamptz not null default now(),
 finished_at timestamptz,
 unique(account_id,user_id,request_id)
);
create index reviews_grant_status on public.reviews(grant_id,status);
create table public.review_results(
 review_id uuid primary key references public.reviews(id),
 similarity jsonb not null,
 ai_estimate jsonb not null,
 created_at timestamptz not null default now()
);
-- Private repository metadata; content must use a private bucket and server-side authorization.
create table public.repository_documents(
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 uploaded_by uuid not null references auth.users(id),
 private_object_key text not null unique,
 created_at timestamptz not null default now()
);
create function public.member_role(p_account uuid) returns text language sql stable security definer set search_path='' as $$
 select m.role from public.memberships m where m.account_id=p_account and m.user_id=auth.uid()
$$;
alter table public.accounts enable row level security;
alter table public.memberships enable row level security;
alter table public.licenses enable row level security;
alter table public.credit_grants enable row level security;
alter table public.reviews enable row level security;
alter table public.review_results enable row level security;
alter table public.repository_documents enable row level security;
revoke all on public.accounts,public.memberships,public.licenses,public.credit_grants,public.reviews,public.review_results,public.repository_documents from anon,authenticated;
grant select on public.accounts,public.memberships,public.licenses,public.reviews,public.review_results to authenticated;
create policy accounts_read on public.accounts for select to authenticated using(public.member_role(id) is not null);
create policy membership_read on public.memberships for select to authenticated using(user_id=auth.uid() or public.member_role(account_id)='admin');
create policy licenses_read on public.licenses for select to authenticated using(public.member_role(account_id) is not null);
create policy reviews_read on public.reviews for select to authenticated using(public.member_role(account_id) is not null and (user_id=auth.uid() or public.member_role(account_id)='admin'));
-- Confidential reports are visible to the submitting user, not every teacher or institutional admin.
create policy results_read on public.review_results for select to authenticated using(exists(select 1 from public.reviews r where r.id=review_id and r.user_id=auth.uid() and public.member_role(r.account_id) is not null));
create function public.ensure_personal(p_user uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid; local_month timestamp;
begin
 if p_user is null then raise exception 'authentication required';end if;
 insert into public.accounts(name,kind,owner_id) values('Cuenta individual','personal',p_user) on conflict(owner_id) where kind='personal' do nothing;
 select id into a from public.accounts where owner_id=p_user and kind='personal';
 insert into public.memberships values(a,p_user,'admin') on conflict do nothing;
 local_month:=date_trunc('month',now() at time zone 'America/Guayaquil');
 insert into public.credit_grants(account_id,kind,period_key,quantity,starts_at,ends_at)
 values(a,'free',to_char(local_month,'YYYY-MM'),2,local_month at time zone 'America/Guayaquil',(local_month+interval '1 month') at time zone 'America/Guayaquil')
 on conflict(account_id,period_key) where kind='free' do nothing;
 return a;
end $$;
create view public.active_grants with(security_invoker=true) as
 select g.* from public.credit_grants g join public.accounts a on a.id=g.account_id
 left join public.licenses l on l.id=g.license_id and l.account_id=g.account_id
 where g.starts_at<=now() and (g.ends_at is null or g.ends_at>now())
 and ((a.kind='personal' and g.kind in ('free','purchase','monthly')) or
 (a.kind='institution' and g.kind='institution' and l.revoked_at is null and l.starts_at<=now() and l.ends_at>now()));
revoke all on public.active_grants from anon,authenticated;
create function public.my_balances() returns table(account_id uuid,name text,allocated bigint,used bigint,available bigint,next_expiry timestamptz) language plpgsql security definer set search_path='' as $$
begin
 perform public.ensure_personal(auth.uid());
 return query
 select a.id,a.name,coalesce(sum(g.quantity),0)::bigint,
 coalesce(sum(c.completed),0)::bigint,
 coalesce(sum(g.quantity-coalesce(c.completed,0)-coalesce(c.reserved,0)),0)::bigint,
 min(least(g.ends_at,l.ends_at))
 from public.accounts a join public.memberships m on m.account_id=a.id and m.user_id=auth.uid()
 left join public.active_grants g on g.account_id=a.id
 left join public.licenses l on l.id=g.license_id
 left join lateral (select count(*) filter(where r.status='completed') completed,count(*) filter(where r.status='reserved' and r.created_at>now()-interval '30 minutes') reserved from public.reviews r where r.grant_id=g.id) c on true
 group by a.id,a.name order by a.name;
end $$;
-- Trusted server only. Every client uses the same account lock, no direct writes.
create function public.reserve_review(p_user uuid,p_account uuid,p_request uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare g uuid; rid uuid;
begin
 if p_user is null or p_request is null then raise exception 'invalid request';end if;
 perform public.ensure_personal(p_user);
 perform 1 from public.accounts where id=p_account for update;
 if not exists(select 1 from public.memberships where account_id=p_account and user_id=p_user) then raise exception 'not authorized';end if;
 update public.reviews set status='failed',finished_at=now() where account_id=p_account and status='reserved' and created_at<=now()-interval '30 minutes';
 select id into rid from public.reviews where account_id=p_account and user_id=p_user and request_id=p_request;
 if found then return rid;end if;
 select a.id into g from public.active_grants a left join public.licenses l on l.id=a.license_id where a.account_id=p_account
 and a.quantity>(select count(*) from public.reviews r where r.grant_id=a.id and r.status in ('reserved','completed'))
 order by least(a.ends_at,l.ends_at) asc nulls last,a.id limit 1;
 if g is null then raise exception 'no available credits';end if;
 insert into public.reviews(account_id,user_id,grant_id,request_id) values(p_account,p_user,g,p_request) returning id into rid;
 return rid;
end $$;
create function public.finish_review(p_review uuid,p_success boolean,p_similarity jsonb default null,p_ai jsonb default null) returns text language plpgsql security definer set search_path='' as $$
declare a uuid; r public.reviews%rowtype;
begin
 select account_id into a from public.reviews where id=p_review;
 if not found then raise exception 'review not found';end if;
 perform 1 from public.accounts where id=a for update;
 select * into r from public.reviews where id=p_review;
 if r.status<>'reserved' then return r.status;end if;
 if not p_success or r.created_at<=now()-interval '30 minutes' then
 update public.reviews set status='failed',finished_at=now() where id=p_review;return 'failed';end if;
 if p_similarity is null or p_ai is null or jsonb_typeof(p_similarity)<>'object' or jsonb_typeof(p_ai)<>'object' or p_similarity='{}'::jsonb or p_ai='{}'::jsonb then raise exception 'both validated results required';end if;
 insert into public.review_results(review_id,similarity,ai_estimate) values(p_review,p_similarity,p_ai);
 update public.reviews set status='completed',finished_at=now() where id=p_review;
 return 'completed';
end $$;
revoke all on function public.member_role(uuid),public.ensure_personal(uuid),public.my_balances(),public.reserve_review(uuid,uuid,uuid),public.finish_review(uuid,boolean,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.member_role(uuid),public.my_balances() to authenticated;
grant execute on function public.reserve_review(uuid,uuid,uuid),public.finish_review(uuid,boolean,jsonb,jsonb),public.ensure_personal(uuid) to service_role;
commit;