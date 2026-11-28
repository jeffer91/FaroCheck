-- Block 18: versioned personal offers, subscription cycles and grant provenance.
-- No paid offer, subscription, order or credit is seeded. No payment verification is simulated.
begin;
create table fc_private.individual_offers(
 id uuid primary key default gen_random_uuid(),
 code text not null check(code ~ '^[a-z][a-z0-9_-]{1,49}$'),
 version int not null check(version>=1),
 kind text not null check(kind in ('purchase','monthly')),
 quantity int not null check(quantity between 1 and 100000),
 price_minor bigint not null check(price_minor between 1 and 100000000),
 currency text not null default 'USD' check(currency='USD'),
 validity_days int check(validity_days between 1 and 3650),
 terms_ref text not null check(char_length(btrim(terms_ref)) between 1 and 300),
 enabled boolean not null default false,
 created_at timestamptz not null default now(),
 unique(code,version),
 check(kind<>'monthly' or validity_days is null)
);
create unique index fc_one_active_offer on fc_private.individual_offers(code) where enabled;
create function fc_private.immutable_offer() returns trigger language plpgsql set search_path='' as $$
begin
 if (to_jsonb(new)-'enabled') is distinct from (to_jsonb(old)-'enabled') then raise exception 'create a new offer version';end if;
 return new;
end $$;
create trigger fc_offer_immutable before update on fc_private.individual_offers for each row execute function fc_private.immutable_offer();
create table fc_private.individual_subscriptions(
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 offer_id uuid not null references fc_private.individual_offers(id),
 provider text not null check(provider ~ '^[a-z][a-z0-9_-]{1,39}$'),
 provider_subscription_ref text not null check(char_length(btrim(provider_subscription_ref)) between 1 and 255),
 status text not null check(status in ('pending','active','past_due','cancel_at_period_end','cancelled','expired')),
 created_at timestamptz not null default now(),
 unique(provider,provider_subscription_ref),
 unique(id,account_id)
);
create table fc_private.individual_paid_cycles(
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 offer_id uuid not null references fc_private.individual_offers(id),
 subscription_id uuid,
 -- Only verified payment integration (block 20) may insert rows. Never accept browser assertions.
 provider text not null check(provider ~ '^[a-z][a-z0-9_-]{1,39}$'),
 payment_ref text not null check(char_length(btrim(payment_ref)) between 1 and 255),
 paid_minor bigint not null check(paid_minor>0),
 currency text not null check(currency='USD'),
 starts_at timestamptz not null,
 ends_at timestamptz,
 verified_at timestamptz not null,
 grant_id uuid not null unique,
 created_at timestamptz not null default now(),
 unique(provider,payment_ref),
 foreign key(subscription_id,account_id) references fc_private.individual_subscriptions(id,account_id),
 foreign key(grant_id,account_id) references public.credit_grants(id,account_id),
 check(ends_at is null or ends_at>starts_at),
 check(subscription_id is null or ends_at is not null)
);
create unique index fc_subscription_cycle_start on fc_private.individual_paid_cycles(subscription_id,starts_at) where subscription_id is not null;
create index fc_personal_paid_account on fc_private.individual_paid_cycles(account_id,starts_at);
create function fc_private.validate_paid_cycle() returns trigger language plpgsql set search_path='' as $$
declare o fc_private.individual_offers%rowtype; g public.credit_grants%rowtype;
begin
 perform 1 from public.accounts a where a.id=new.account_id and a.kind='personal' for update;
 if not found then raise exception 'personal account required';end if;
 select * into o from fc_private.individual_offers where id=new.offer_id;
 select * into g from public.credit_grants where id=new.grant_id and account_id=new.account_id;
 if o.id is null or g.id is null or new.paid_minor<>o.price_minor or new.currency<>o.currency or g.quantity<>o.quantity or g.kind<>o.kind
 or g.starts_at is distinct from new.starts_at or g.ends_at is distinct from new.ends_at or new.verified_at>clock_timestamp() then raise exception 'offer/grant mismatch';end if;
 if o.kind='purchase' then
 if new.subscription_id is not null or new.ends_at is distinct from (case when o.validity_days is null then null::timestamptz else new.starts_at+o.validity_days*interval '24 hours' end) then raise exception 'invalid package term';end if;
 else
 if new.subscription_id is null or new.ends_at is null or new.ends_at-new.starts_at<interval '27 days' or new.ends_at-new.starts_at>interval '32 days' then raise exception 'invalid monthly cycle';end if;
 if not exists(select 1 from fc_private.individual_subscriptions s where s.id=new.subscription_id and s.account_id=new.account_id and s.offer_id=o.id and s.provider=new.provider) then raise exception 'subscription mismatch';end if;
 if exists(select 1 from fc_private.individual_paid_cycles c where c.subscription_id=new.subscription_id and tstzrange(c.starts_at,c.ends_at,'[)')&&tstzrange(new.starts_at,new.ends_at,'[)')) then raise exception 'overlapping cycle';end if;
 end if;
 return new;
end $$;
create trigger fc_paid_cycle_check before insert on fc_private.individual_paid_cycles for each row execute function fc_private.validate_paid_cycle();
alter table fc_private.individual_offers enable row level security;
alter table fc_private.individual_subscriptions enable row level security;
alter table fc_private.individual_paid_cycles enable row level security;
revoke all on fc_private.individual_offers,fc_private.individual_subscriptions,fc_private.individual_paid_cycles from public,anon,authenticated,service_role;
revoke all on function fc_private.immutable_offer(),fc_private.validate_paid_cycle() from public,anon,authenticated,service_role;
-- No service role can directly mint credits. Future verified payment RPC must be security definer.
revoke insert,update,delete,truncate on public.credit_grants from public,anon,authenticated,service_role;
-- Preserve free grants and existing institutional behavior; paid grants need durable verified provenance.
create or replace view public.active_grants with(security_invoker=true) as
 select g.* from public.credit_grants g join public.accounts a on a.id=g.account_id
 left join public.licenses l on l.id=g.license_id and l.account_id=g.account_id
 where g.starts_at<=now() and (g.ends_at is null or g.ends_at>now())
 and ((a.kind='personal' and (g.kind='free' or (g.kind in ('purchase','monthly') and exists(
 select 1 from fc_private.individual_paid_cycles c where c.grant_id=g.id and c.account_id=g.account_id))))
 or (a.kind='institution' and g.kind='institution' and l.revoked_at is null and l.starts_at<=now() and l.ends_at>now()));
revoke all on public.active_grants from public,anon,authenticated,service_role;
-- Public catalog reveals only approved enabled versions; currently empty.
create function public.fc_individual_catalog() returns table(code text,version int,kind text,quantity int,price_minor bigint,currency text,validity_days int)
language sql stable security definer set search_path='' as $$
 select o.code,o.version,o.kind,o.quantity,o.price_minor,o.currency,o.validity_days from fc_private.individual_offers o where o.enabled order by o.kind,o.price_minor,o.code
$$;
-- Read current buckets with verified owner identity and lazy monthly free grant.
create function public.fc_my_individual_credits() returns table(kind text,allocated bigint,used bigint,reserved bigint,available bigint,next_expiry timestamptz)
language plpgsql security definer set search_path='' as $$
declare a uuid;
begin
 a:=public.ensure_personal(auth.uid());
 return query select g.kind,sum(g.quantity)::bigint,sum(c.used)::bigint,sum(c.reserved)::bigint,
 sum(g.quantity-c.used-c.reserved)::bigint,min(g.ends_at)
 from public.active_grants g
 cross join lateral(select count(*) filter(where r.status='completed') used,count(*) filter(where r.status='reserved' and r.created_at>now()-interval '30 minutes') reserved from public.reviews r where r.grant_id=g.id) c
 where g.account_id=a group by g.kind order by g.kind;
end $$;
create function public.fc_my_subscriptions() returns table(id uuid,offer_code text,status text,paid_through timestamptz)
language plpgsql security definer set search_path='' as $$
declare a uuid;
begin
 a:=public.ensure_personal(auth.uid());
 return query select s.id,o.code,s.status,max(c.ends_at) from fc_private.individual_subscriptions s
 join fc_private.individual_offers o on o.id=s.offer_id
 left join fc_private.individual_paid_cycles c on c.subscription_id=s.id
 where s.account_id=a group by s.id,o.code,s.status order by s.created_at desc;
end $$;
revoke all on function public.fc_individual_catalog(),public.fc_my_individual_credits(),public.fc_my_subscriptions() from public,anon,authenticated;
grant execute on function public.fc_individual_catalog() to anon,authenticated;
grant execute on function public.fc_my_individual_credits(),public.fc_my_subscriptions() to authenticated;
commit;
