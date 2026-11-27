-- Block 03: apply only to dedicated FaroCheck project after 001 and 002.
begin;
-- Enforce same-tenant references even for privileged server mistakes.
alter table public.licenses add constraint fc_license_account_unique unique(id,account_id);
alter table public.credit_grants add constraint fc_grant_account_unique unique(id,account_id);
alter table public.credit_grants add constraint fc_grant_license_scope foreign key(license_id,account_id) references public.licenses(id,account_id);
alter table public.reviews add constraint fc_review_grant_scope foreign key(grant_id,account_id) references public.credit_grants(id,account_id);
alter table public.reviews add constraint fc_review_status_times check((status='reserved' and finished_at is null) or (status in ('completed','failed') and finished_at is not null and finished_at>=created_at));
-- Administrative roles are not inferred from user-controlled profile metadata.
create schema fc_private;
revoke all on schema fc_private from public,anon,authenticated;
grant usage on schema fc_private to service_role;
create table fc_private.staff_roles(
 user_id uuid not null references auth.users(id),
 role text not null check(role in ('control_admin','business_admin','security_admin')),
 granted_at timestamptz not null default now(),
 revoked_at timestamptz,
 primary key(user_id,role)
);
alter table fc_private.staff_roles enable row level security;
revoke all on fc_private.staff_roles from public,anon,authenticated;
grant select,insert,update on fc_private.staff_roles to service_role;
-- Server-owned audit foundation. Do not write credentials, document contents, or payment card data.
create table fc_private.audit_events(
 id uuid primary key default gen_random_uuid(),
 actor_id uuid references auth.users(id) on delete set null,
 account_id uuid references public.accounts(id) on delete set null,
 event_code text not null check(event_code ~ '^[a-z][a-z0-9_.-]{0,79}$'),
 outcome text not null check(outcome in ('success','denied','failure')),
 request_id uuid,
 created_at timestamptz not null default now()
);
create index fc_audit_time on fc_private.audit_events(created_at desc);
alter table fc_private.audit_events enable row level security;
revoke all on fc_private.audit_events from public,anon,authenticated,service_role;
grant insert,select on fc_private.audit_events to service_role;
-- Return only the caller's administrative permissions; require verified email and MFA (aal2).
create function public.fc_staff_access() returns table(role text) language sql stable security definer set search_path='' as $$
 select s.role from fc_private.staff_roles s
 join auth.users u on u.id=s.user_id
 where s.user_id=auth.uid() and u.email_confirmed_at is not null
 and s.revoked_at is null and auth.jwt()->>'aal'='aal2'
$$;
revoke all on function public.fc_staff_access() from public,anon,authenticated;
grant execute on function public.fc_staff_access() to authenticated;
-- All direct client mutations remain prohibited, including balance and report data.
revoke all on public.accounts,public.memberships,public.licenses,public.credit_grants,public.reviews,public.review_results,public.repository_documents,public.file_assets,public.active_grants from public,anon,authenticated;
grant select on public.accounts,public.memberships,public.licenses,public.reviews,public.review_results to authenticated;
-- Memberships are visible only to active members, with account administrators able to see their team.
drop policy membership_read on public.memberships;
create policy membership_read on public.memberships for select to authenticated
 using(public.member_role(account_id) is not null and (user_id=auth.uid() or public.member_role(account_id)='admin'));
-- Require confirmed email for credit provisioning; invoked by existing balance and reservation RPCs.
create or replace function public.ensure_personal(p_user uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid; local_month timestamp;
begin
 if p_user is null or not exists(select 1 from auth.users u where u.id=p_user and u.email_confirmed_at is not null) then
  raise exception 'verified account required' using errcode='42501';
 end if;
 insert into public.accounts(name,kind,owner_id) values('Cuenta individual','personal',p_user) on conflict(owner_id) where kind='personal' do nothing;
 select id into a from public.accounts where owner_id=p_user and kind='personal';
 insert into public.memberships values(a,p_user,'admin') on conflict do nothing;
 local_month:=date_trunc('month',now() at time zone 'America/Guayaquil');
 insert into public.credit_grants(account_id,kind,period_key,quantity,starts_at,ends_at)
 values(a,'free',to_char(local_month,'YYYY-MM'),2,local_month at time zone 'America/Guayaquil',(local_month+interval '1 month') at time zone 'America/Guayaquil')
 on conflict(account_id,period_key) where kind='free' do nothing;
 return a;
end $$;
revoke all on function public.ensure_personal(uuid) from public,anon,authenticated;
grant execute on function public.ensure_personal(uuid) to service_role;
-- Authorized per-file decision, for a verified caller. No keys or file content returned.
-- Institutional corpus is deliberately not downloadable through this RPC.
-- Backend must verify user's JWT and repeat this check immediately before signing a short-lived URL.
create function public.fc_can_download_report(p_asset uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(
 select 1 from public.file_assets f
 join public.reviews r on r.id=f.review_id and r.account_id=f.account_id
 join public.memberships m on m.account_id=r.account_id and m.user_id=auth.uid()
 join auth.users u on u.id=m.user_id
 where f.id=p_asset and f.bucket_id='fc-review-reports' and f.lifecycle='available'
 and (f.expires_at is null or f.expires_at>now()) and r.status='completed'
 and r.user_id=auth.uid() and u.email_confirmed_at is not null
 )
$$;
revoke all on function public.fc_can_download_report(uuid) from public,anon,authenticated;
grant execute on function public.fc_can_download_report(uuid) to authenticated;
-- Security definer entrypoints are explicit; privileged consumption is never callable by clients.
revoke all on function public.reserve_review(uuid,uuid,uuid),public.finish_review(uuid,boolean,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_review(uuid,uuid,uuid),public.finish_review(uuid,boolean,jsonb,jsonb) to service_role;
commit;
