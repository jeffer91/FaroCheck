-- Block 19: institutional licenses, payment provenance, shared team and aggregate usage.
begin;
create table fc_private.institution_offers(
 id uuid primary key default gen_random_uuid(),
 code text not null check(code ~ '^[a-z][a-z0-9_-]{1,49}$'),
 version int not null check(version>=1),
 kind text not null check(kind in ('license','topup')),
 term_months int check(term_months in (6,12)),
 quantity int not null check(quantity between 1 and 1000000),
 price_minor bigint not null check(price_minor between 1 and 1000000000),
 currency text not null default 'USD' check(currency='USD'),
 terms_ref text not null check(char_length(btrim(terms_ref)) between 1 and 300),
 enabled boolean not null default false,
 unique(code,version),
 check((kind='license' and term_months is not null) or (kind='topup' and term_months is null))
);
create unique index fc_institution_offer_active on fc_private.institution_offers(code) where enabled;
create trigger fc_institution_offer_immutable before update on fc_private.institution_offers for each row execute function fc_private.immutable_offer();
create table fc_private.institution_paid_grants(
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 license_id uuid not null,
 grant_id uuid not null unique,
 offer_id uuid not null references fc_private.institution_offers(id),
 provider text not null check(provider ~ '^[a-z][a-z0-9_-]{1,39}$'),
 payment_ref text not null check(char_length(btrim(payment_ref)) between 1 and 255),
 paid_minor bigint not null check(paid_minor>0),
 currency text not null check(currency='USD'),
 verified_at timestamptz not null,
 unique(provider,payment_ref),
 foreign key(license_id,account_id) references public.licenses(id,account_id),
 foreign key(grant_id,account_id) references public.credit_grants(id,account_id)
);
create function fc_private.institution_grant_check() returns trigger language plpgsql set search_path='' as $$
declare o fc_private.institution_offers%rowtype; g public.credit_grants%rowtype; l public.licenses%rowtype;
begin
 perform 1 from public.accounts where id=new.account_id and kind='institution' for update;
 if not found then raise exception 'institution required';end if;
 select * into o from fc_private.institution_offers where id=new.offer_id;
 select * into l from public.licenses where id=new.license_id and account_id=new.account_id;
 select * into g from public.credit_grants where id=new.grant_id and account_id=new.account_id;
 if o.id is null or l.id is null or g.id is null or l.revoked_at is not null or new.verified_at>clock_timestamp()
 or new.paid_minor<>o.price_minor or new.currency<>o.currency or g.quantity<>o.quantity or g.kind<>'institution'
 or g.license_id is distinct from l.id or g.starts_at<l.starts_at or g.ends_at is distinct from l.ends_at then raise exception 'institution grant mismatch';end if;
 if o.kind='license' then
 if o.term_months<>l.term_months or g.starts_at<>l.starts_at
 or l.ends_at is distinct from (((l.starts_at at time zone 'America/Guayaquil')+make_interval(months=>l.term_months)) at time zone 'America/Guayaquil')
 or exists(select 1 from fc_private.institution_paid_grants p join fc_private.institution_offers a on a.id=p.offer_id where p.license_id=l.id and a.kind='license')
 or exists(select 1 from public.licenses x where x.account_id=l.account_id and x.id<>l.id and x.revoked_at is null and tstzrange(x.starts_at,x.ends_at,'[)')&&tstzrange(l.starts_at,l.ends_at,'[)')) then raise exception 'invalid license term';end if;
 else
 if not exists(select 1 from fc_private.institution_paid_grants p join fc_private.institution_offers a on a.id=p.offer_id where p.license_id=l.id and a.kind='license') or g.starts_at>=l.ends_at then raise exception 'active base license required';end if;
 end if;
 return new;
end $$;
create trigger fc_institution_grant_check before insert on fc_private.institution_paid_grants for each row execute function fc_private.institution_grant_check();
create table fc_private.institution_invites(
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 email text not null check(char_length(email) between 3 and 254 and email=lower(btrim(email))),
 role text not null check(role in ('admin','reviewer')),
 code_hash text not null unique check(code_hash ~ '^[a-f0-9]{64}$'),
 invited_by uuid not null references auth.users(id),
 expires_at timestamptz not null,
 accepted_at timestamptz,
 revoked_at timestamptz,
 created_at timestamptz not null default now()
);
create index fc_institution_invite_pending on fc_private.institution_invites(account_id,email) where accepted_at is null and revoked_at is null;
alter table fc_private.institution_offers enable row level security;
alter table fc_private.institution_paid_grants enable row level security;
alter table fc_private.institution_invites enable row level security;
revoke all on fc_private.institution_offers,fc_private.institution_paid_grants,fc_private.institution_invites from public,anon,authenticated,service_role;
revoke all on function fc_private.institution_grant_check() from public,anon,authenticated,service_role;
revoke insert,update,delete,truncate on public.accounts,public.memberships,public.licenses from public,anon,authenticated,service_role;
-- Paid institutional grants are unusable until block 20 creates verified provenance.
create or replace view public.active_grants with(security_invoker=true) as
 select g.* from public.credit_grants g join public.accounts a on a.id=g.account_id
 left join public.licenses l on l.id=g.license_id and l.account_id=g.account_id
 where g.starts_at<=now() and (g.ends_at is null or g.ends_at>now())
 and ((a.kind='personal' and (g.kind='free' or (g.kind in ('purchase','monthly') and exists(
 select 1 from fc_private.individual_paid_cycles c where c.grant_id=g.id and c.account_id=g.account_id))))
 or (a.kind='institution' and g.kind='institution' and l.revoked_at is null and l.starts_at<=now() and l.ends_at>now()
 and exists(select 1 from fc_private.institution_paid_grants p where p.grant_id=g.id and p.account_id=a.id and p.license_id=l.id)));
revoke all on public.active_grants from public,anon,authenticated,service_role;
create function public.fc_institution_overview(p_account uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.accounts%rowtype; member text; terms jsonb; usage jsonb:='[]'::jsonb; more boolean:=false;
begin
 select * into a from public.accounts where id=p_account and kind='institution';
 if not found then return null;end if;
 select m.role into member from public.memberships m join auth.users u on u.id=m.user_id where m.account_id=a.id and m.user_id=auth.uid() and u.email_confirmed_at is not null;
 if member is null then return null;end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.starts_at desc),'[]'::jsonb) into terms from (
 select l.id,l.term_months,l.starts_at,l.ends_at,case when l.revoked_at is not null then 'revoked' when l.ends_at<=now() then 'expired' when l.starts_at>now() then 'scheduled' else 'active' end status
 from public.licenses l where l.account_id=a.id and exists(select 1 from fc_private.institution_paid_grants p join fc_private.institution_offers o on o.id=p.offer_id where p.license_id=l.id and o.kind='license')
 order by l.starts_at desc limit 20) x;
 if member='admin' then
 -- Lifetime aggregate counts; former members retain totals but no document IDs, text, scores or emails.
 with members as (
 select m.user_id,m.role from public.memberships m where m.account_id=a.id
 union all select distinct r.user_id,'former' from public.reviews r where r.account_id=a.id and not exists(select 1 from public.memberships m where m.account_id=a.id and m.user_id=r.user_id)
 ), counts as (
 select r.user_id,count(*) filter(where r.status='completed') completed,count(*) filter(where r.status='reserved' and r.created_at>now()-interval '30 minutes') reserved,count(*) filter(where r.status='failed' or (r.status='reserved' and r.created_at<=now()-interval '30 minutes')) failed from public.reviews r where r.account_id=a.id group by r.user_id
 ), items as (
 select m.user_id,m.role,case when m.role='former' then m.user_id::text else left(coalesce(nullif(btrim(u.raw_user_meta_data->>'display_name'),''),m.user_id::text),80) end name,
 coalesce(c.completed,0) completed,coalesce(c.reserved,0) reserved,coalesce(c.failed,0) failed
 from members m left join counts c on c.user_id=m.user_id left join auth.users u on u.id=m.user_id
 order by coalesce(c.completed,0) desc,m.user_id limit 101
 ) select coalesce(jsonb_agg(to_jsonb(items) order by completed desc,user_id),'[]'::jsonb),count(*)>100 into usage,more from items;
 end if;
 return jsonb_build_object('name',a.name,'role',member,'owner',a.owner_id=auth.uid(),'licenses',terms,'usage',usage,'more_usage',more,'can_manage',member='admin' and auth.jwt()->>'aal'='aal2');
end $$;
-- Explicit invitation acceptance by a verified email; no automatic access by email lookup.
create function public.fc_institution_invite(p_account uuid,p_email text,p_role text default 'reviewer') returns text
language plpgsql security definer set search_path='' as $$
declare a public.accounts%rowtype; code text; normalized text:=lower(btrim(p_email));
begin
 if p_role is null or p_role not in ('reviewer','admin') or normalized is null or length(normalized)>254 or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'invalid invitation';end if;
 select * into a from public.accounts where id=p_account and kind='institution' for update;
 if not found or coalesce(auth.jwt()->>'aal','')<>'aal2' or not exists(select 1 from public.memberships m join auth.users u on u.id=m.user_id where m.account_id=p_account and m.user_id=auth.uid() and m.role='admin' and u.email_confirmed_at is not null) or (p_role='admin' and a.owner_id<>auth.uid()) then raise exception 'denied' using errcode='42501';end if;
 if (select count(*) from fc_private.institution_invites i where i.account_id=p_account and i.created_at>now()-interval '1 hour')>=30 then raise exception 'invitation rate limit';end if;
 update fc_private.institution_invites set revoked_at=now() where account_id=p_account and email=normalized and accepted_at is null and revoked_at is null;
 code:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into fc_private.institution_invites(account_id,email,role,code_hash,invited_by,expires_at)
 values(p_account,normalized,p_role,encode(sha256(convert_to(code,'UTF8')),'hex'),auth.uid(),now()+interval '48 hours');
 insert into fc_private.audit_events(actor_id,account_id,event_code,outcome) values(auth.uid(),p_account,'institution.invite','success');
 return code;
end $$;
create function public.fc_institution_accept(p_code text) returns uuid
language plpgsql security definer set search_path='' as $$
declare i fc_private.institution_invites%rowtype; target uuid; email_verified text; a public.accounts%rowtype;
begin
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' or auth.uid() is null then raise exception 'invalid invitation';end if;
 select lower(btrim(u.email)) into email_verified from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null;
 if email_verified is null then raise exception 'denied';end if;
 select account_id into target from fc_private.institution_invites where code_hash=encode(sha256(convert_to(p_code,'UTF8')),'hex');
 if target is null then raise exception 'invalid invitation';end if;
 select * into a from public.accounts where id=target and kind='institution' for update;
 if not found then raise exception 'invalid invitation';end if;
 select * into i from fc_private.institution_invites where account_id=target and code_hash=encode(sha256(convert_to(p_code,'UTF8')),'hex') for update;
 if not found or i.revoked_at is not null or i.accepted_at is not null or i.expires_at<=clock_timestamp() or i.email<>email_verified
 or not exists(select 1 from public.memberships m where m.account_id=target and m.user_id=i.invited_by and m.role='admin')
 or (i.role='admin' and i.invited_by<>a.owner_id) then raise exception 'invalid invitation';end if;
 -- Existing role is never silently elevated or overwritten by an invitation.
 if exists(select 1 from public.memberships m where m.account_id=target and m.user_id=auth.uid()) then raise exception 'already a member';end if;
 insert into public.memberships(account_id,user_id,role) values(target,auth.uid(),i.role);
 update fc_private.institution_invites set accepted_at=clock_timestamp() where id=i.id;
 insert into fc_private.audit_events(actor_id,account_id,event_code,outcome) values(auth.uid(),target,'institution.accept','success');
 return target;
end $$;
create function public.fc_institution_remove(p_account uuid,p_user uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare a public.accounts%rowtype; target_role text;
begin
 select * into a from public.accounts where id=p_account and kind='institution' for update;
 if not found or p_user is null or p_user=a.owner_id or p_user=auth.uid() or coalesce(auth.jwt()->>'aal','')<>'aal2' or not exists(select 1 from public.memberships m join auth.users u on u.id=m.user_id where m.account_id=p_account and m.user_id=auth.uid() and m.role='admin' and u.email_confirmed_at is not null) then raise exception 'denied' using errcode='42501';end if;
 select role into target_role from public.memberships where account_id=p_account and user_id=p_user;
 if target_role is null then return false;end if;
 if target_role='admin' and a.owner_id<>auth.uid() then raise exception 'owner required';end if;
 delete from public.memberships where account_id=p_account and user_id=p_user;
 update fc_private.institution_invites set revoked_at=clock_timestamp() where account_id=p_account and accepted_at is null and revoked_at is null and (invited_by=p_user or email=(select lower(btrim(u.email)) from auth.users u where u.id=p_user));
 update public.reviews set status='failed',finished_at=clock_timestamp() where account_id=p_account and user_id=p_user and status='reserved';
 insert into fc_private.audit_events(actor_id,account_id,event_code,outcome) values(auth.uid(),p_account,'institution.remove','success');
 return true;
end $$;
revoke all on function public.fc_institution_overview(uuid),public.fc_institution_invite(uuid,text,text),public.fc_institution_accept(text),public.fc_institution_remove(uuid,uuid) from public,anon,authenticated;
grant execute on function public.fc_institution_overview(uuid),public.fc_institution_invite(uuid,text,text),public.fc_institution_accept(text),public.fc_institution_remove(uuid,uuid) to authenticated;
commit;
