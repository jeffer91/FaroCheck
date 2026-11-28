-- Block 20: globally unique payments, atomic accreditation, refund holds, internal receipts.
begin;
create table fc_private.payment_providers(
 provider text primary key check(provider ~ '^[a-z][a-z0-9_-]{1,39}$'),
 enabled boolean not null default false,
 merchant_ref text,
 approval_ref text,
 check(not enabled or (merchant_ref is not null and length(btrim(merchant_ref))>0 and approval_ref is not null and length(btrim(approval_ref))>0))
);
insert into fc_private.payment_providers(provider) values('payphone'),('paypal'),('kushki');
create table fc_private.payment_orders(
 id uuid primary key default gen_random_uuid(), account_id uuid not null references public.accounts(id),
 requested_by uuid not null references auth.users(id), request_id uuid not null,
 provider text not null references fc_private.payment_providers(provider), merchant_ref text not null,
 individual_offer uuid references fc_private.individual_offers(id), institution_offer uuid references fc_private.institution_offers(id),
 kind text not null check(kind in ('purchase','monthly','license','topup')),
 amount_minor bigint not null check(amount_minor between 1 and 1000000000), currency text not null check(currency='USD'),
 quantity int not null check(quantity>0), license_id uuid, subscription_id uuid,
 status text not null default 'pending' check(status in ('pending','settled','refund_review','refunded')),
 created_at timestamptz not null default now(), expires_at timestamptz not null,
 unique(account_id,requested_by,request_id),
 foreign key(license_id,account_id) references public.licenses(id,account_id),
 foreign key(subscription_id,account_id) references fc_private.individual_subscriptions(id,account_id),
 check((individual_offer is not null)<>(institution_offer is not null)),
 check(expires_at>created_at),
 check((kind in ('purchase','monthly'))=(individual_offer is not null)),
 check(kind<>'topup' or license_id is not null),
 check(kind='monthly' or subscription_id is null)
);
create table fc_private.payment_captures(
 id uuid primary key default gen_random_uuid(), order_id uuid not null unique references fc_private.payment_orders(id),
 provider text not null references fc_private.payment_providers(provider), payment_ref text not null,
 amount_minor bigint not null check(amount_minor>0), currency text not null check(currency='USD'),
 paid_at timestamptz not null, verified_at timestamptz not null default now(),
 grant_id uuid not null unique references public.credit_grants(id), receipt_code uuid not null unique default gen_random_uuid(),
 unique(provider,payment_ref)
);
create table fc_private.payment_events(
 provider text not null references fc_private.payment_providers(provider), event_ref text not null,
 order_id uuid not null references fc_private.payment_orders(id), kind text not null check(kind in ('capture','refund')),
 payload_hash text not null, received_at timestamptz not null default now(), primary key(provider,event_ref)
);
create table fc_private.payment_refunds(
 id uuid primary key default gen_random_uuid(), capture_id uuid not null references fc_private.payment_captures(id),
 provider text not null references fc_private.payment_providers(provider), refund_ref text not null,
 amount_minor bigint not null check(amount_minor>0), currency text not null check(currency='USD'),
 verified_at timestamptz not null default now(), unique(provider,refund_ref)
);
create table fc_private.credit_holds(
 grant_id uuid primary key references public.credit_grants(id), reason text not null check(reason in ('refund_review','refunded','license_refunded')),
 created_at timestamptz not null default now()
);
-- Internal receipt is not a tax invoice. Fiscal integration stays disabled.
create table fc_private.billing_documents(
 capture_id uuid primary key references fc_private.payment_captures(id),
 status text not null default 'pending_fiscal_review' check(status in ('pending_fiscal_review','authorized','rejected','cancelled')),
 fiscal_ref text, authorized_at timestamptz,
 check(status<>'authorized' or (fiscal_ref is not null and authorized_at is not null))
);
alter table fc_private.payment_providers enable row level security;
alter table fc_private.payment_orders enable row level security;
alter table fc_private.payment_captures enable row level security;
alter table fc_private.payment_events enable row level security;
alter table fc_private.payment_refunds enable row level security;
alter table fc_private.credit_holds enable row level security;
alter table fc_private.billing_documents enable row level security;
revoke all on fc_private.payment_providers,fc_private.payment_orders,fc_private.payment_captures,fc_private.payment_events,fc_private.payment_refunds,fc_private.credit_holds,fc_private.billing_documents from public,anon,authenticated,service_role;
-- Create immutable order from approved offer, not client amount. No order can be created with disabled providers.
create function public.fc_create_payment_order(p_account uuid,p_offer uuid,p_provider text,p_request uuid,p_license uuid default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare a public.accounts%rowtype; v fc_private.payment_providers%rowtype; p fc_private.individual_offers%rowtype; i fc_private.institution_offers%rowtype; existing fc_private.payment_orders%rowtype; result uuid; stamp timestamptz:=clock_timestamp();
begin
 if p_request is null or p_offer is null then raise exception 'invalid request';end if;
 select * into a from public.accounts where id=p_account for update;
 if not found or not exists(select 1 from public.memberships m join auth.users u on u.id=m.user_id where m.account_id=p_account and m.user_id=auth.uid() and m.role='admin' and u.email_confirmed_at is not null) or (a.kind='institution' and (a.owner_id<>auth.uid() or coalesce(auth.jwt()->>'aal','')<>'aal2')) then raise exception 'denied' using errcode='42501';end if;
 select * into existing from fc_private.payment_orders where account_id=p_account and requested_by=auth.uid() and request_id=p_request;
 if found then
 if existing.provider is distinct from p_provider or coalesce(existing.individual_offer,existing.institution_offer) is distinct from p_offer or (existing.kind='topup' and existing.license_id is distinct from p_license) then raise exception 'idempotency conflict';end if;
 return existing.id;
 end if;
 select * into v from fc_private.payment_providers where provider=p_provider and enabled;
 if not found then raise exception 'payments disabled';end if;
 if a.kind='personal' then
 if p_license is not null or a.owner_id<>auth.uid() then raise exception 'invalid personal order';end if;
 select * into p from fc_private.individual_offers where id=p_offer and enabled;
 if not found then raise exception 'offer unavailable';end if;
 insert into fc_private.payment_orders(account_id,requested_by,request_id,provider,merchant_ref,individual_offer,kind,amount_minor,currency,quantity,created_at,expires_at)
 values(p_account,auth.uid(),p_request,v.provider,v.merchant_ref,p.id,p.kind,p.price_minor,p.currency,p.quantity,stamp,stamp+interval '30 minutes') returning id into result;
 else
 select * into i from fc_private.institution_offers where id=p_offer and enabled;
 if not found then raise exception 'offer unavailable';end if;
 if i.kind='topup' then
 if not exists(select 1 from public.licenses l join fc_private.institution_paid_grants pg on pg.license_id=l.id join fc_private.institution_offers o on o.id=pg.offer_id and o.kind='license' where l.id=p_license and l.account_id=p_account and l.revoked_at is null and l.starts_at<=stamp and l.ends_at>stamp and not exists(select 1 from fc_private.credit_holds h where h.grant_id=pg.grant_id)) then raise exception 'active license required';end if;
 elsif p_license is not null then raise exception 'invalid license order';
 end if;
 insert into fc_private.payment_orders(account_id,requested_by,request_id,provider,merchant_ref,institution_offer,kind,amount_minor,currency,quantity,license_id,created_at,expires_at)
 values(p_account,auth.uid(),p_request,v.provider,v.merchant_ref,i.id,i.kind,i.price_minor,i.currency,i.quantity,p_license,stamp,stamp+interval '30 minutes') returning id into result;
 end if;
 return result;
end $$;
create function public.fc_payment_order(p_order uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',o.id,'provider',o.provider,'merchantRef',o.merchant_ref,'currency',o.currency,'amountMinor',o.amount_minor,'kind',o.kind,'subscriptionRef',s.provider_subscription_ref)
 from fc_private.payment_orders o left join fc_private.individual_subscriptions s on s.id=o.subscription_id where o.id=p_order
$$;
-- This entrypoint trusts ONLY a separately authenticated server verifier, never a browser.
-- Cross-product provider/payment_ref uniqueness is enforced by payment_captures.
create function public.fc_settle_payment(p_payment jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o fc_private.payment_orders%rowtype; old fc_private.payment_captures%rowtype; evt fc_private.payment_events%rowtype; v fc_private.payment_providers%rowtype;
 p fc_private.individual_offers%rowtype; i fc_private.institution_offers%rowtype; l public.licenses%rowtype; s fc_private.individual_subscriptions%rowtype;
 target uuid; oid uuid; gid uuid; cid uuid; lid uuid; sid uuid; start_at timestamptz; end_at timestamptz; paid timestamptz; stamp timestamptz; h text;
begin
 if p_payment is null or jsonb_typeof(p_payment)<>'object' or octet_length(p_payment::text)>10000 then raise exception 'invalid payment';end if;
 oid:=(p_payment->>'orderId')::uuid;
 select account_id into target from fc_private.payment_orders where id=oid;
 if target is null then raise exception 'unknown order';end if;
 perform 1 from public.accounts where id=target for update;
 select * into o from fc_private.payment_orders where id=oid for update;
 stamp:=clock_timestamp();paid:=(p_payment->>'paidAt')::timestamptz;
 if p_payment->>'provider' is distinct from o.provider or p_payment->>'merchantRef' is distinct from o.merchant_ref or p_payment->>'currency' is distinct from o.currency or (p_payment->>'amountMinor')::bigint is distinct from o.amount_minor
 or coalesce(length(btrim(p_payment->>'paymentRef')),0) not between 1 and 255 or coalesce(length(btrim(p_payment->>'eventRef')),0) not between 1 and 255 or paid is null or paid<o.created_at or paid>o.expires_at or paid>stamp then raise exception 'payment mismatch';end if;
 h:=encode(sha256(convert_to(p_payment::text,'UTF8')),'hex');
 select * into evt from fc_private.payment_events where provider=o.provider and event_ref=p_payment->>'eventRef';
 if found then
 if evt.order_id<>o.id or evt.kind<>'capture' or evt.payload_hash<>h then raise exception 'event collision';end if;
 return jsonb_build_object('status','duplicate');
 end if;
 select * into old from fc_private.payment_captures where provider=o.provider and payment_ref=p_payment->>'paymentRef';
 if found then
 if old.order_id<>o.id or old.amount_minor<>o.amount_minor or old.paid_at<>paid then raise exception 'capture collision';end if;
 insert into fc_private.payment_events(provider,event_ref,order_id,kind,payload_hash) values(o.provider,p_payment->>'eventRef',o.id,'capture',h);
 return jsonb_build_object('status','duplicate');
 end if;
 select * into v from fc_private.payment_providers where provider=o.provider and enabled and merchant_ref=o.merchant_ref;
 if not found or o.status<>'pending' then raise exception 'settlement disabled or order unavailable';end if;
 if not exists(select 1 from public.memberships m join auth.users u on u.id=m.user_id where m.account_id=o.account_id and m.user_id=o.requested_by and m.role='admin' and u.email_confirmed_at is not null) then raise exception 'owner authorization changed; reconcile payment';end if;
 start_at:=paid;end_at:=null;lid:=null;sid:=null;
 if o.individual_offer is not null then
 select * into p from fc_private.individual_offers where id=o.individual_offer;
 if p.kind='purchase' then
 if p.validity_days is not null then end_at:=start_at+p.validity_days*interval '24 hours';end if;
 else
 start_at:=(p_payment->>'periodStart')::timestamptz;end_at:=(p_payment->>'periodEnd')::timestamptz;
 if start_at is null or end_at is null or end_at<=stamp or start_at>stamp+interval '1 day' or coalesce(length(btrim(p_payment->>'subscriptionRef')),0) not between 1 and 255 then raise exception 'invalid subscription cycle';end if;
 insert into fc_private.individual_subscriptions(account_id,offer_id,provider,provider_subscription_ref,status)
 values(o.account_id,p.id,o.provider,p_payment->>'subscriptionRef','active') on conflict(provider,provider_subscription_ref) do nothing;
 select * into s from fc_private.individual_subscriptions where provider=o.provider and provider_subscription_ref=p_payment->>'subscriptionRef' for update;
 if s.account_id<>o.account_id or s.offer_id<>p.id or s.status not in ('pending','active','past_due') or (o.subscription_id is not null and o.subscription_id<>s.id) then raise exception 'subscription mismatch';end if;
 sid:=s.id;update fc_private.individual_subscriptions set status='active' where id=sid;
 end if;
 insert into public.credit_grants(account_id,kind,quantity,starts_at,ends_at) values(o.account_id,p.kind,o.quantity,start_at,end_at) returning id into gid;
 insert into fc_private.individual_paid_cycles(account_id,offer_id,subscription_id,provider,payment_ref,paid_minor,currency,starts_at,ends_at,verified_at,grant_id)
 values(o.account_id,p.id,sid,o.provider,p_payment->>'paymentRef',o.amount_minor,o.currency,start_at,end_at,stamp,gid);
 else
 select * into i from fc_private.institution_offers where id=o.institution_offer;
 if i.kind='license' then
 -- Queue a renewal after an existing term; never overlap a non-revoked license.
 select greatest(paid,coalesce(max(ends_at),paid)) into start_at from public.licenses where account_id=o.account_id and revoked_at is null and ends_at>paid;
 end_at:=((start_at at time zone 'America/Guayaquil')+make_interval(months=>i.term_months)) at time zone 'America/Guayaquil';
 insert into public.licenses(account_id,term_months,starts_at,ends_at) values(o.account_id,i.term_months,start_at,end_at) returning id into lid;
 else
 select * into l from public.licenses where id=o.license_id and account_id=o.account_id and revoked_at is null and starts_at<=paid and ends_at>stamp for update;
 if not found or exists(select 1 from fc_private.institution_paid_grants pg join fc_private.institution_offers q on q.id=pg.offer_id and q.kind='license' join fc_private.credit_holds h on h.grant_id=pg.grant_id where pg.license_id=l.id) then raise exception 'license unavailable; reconcile payment';end if;
 lid:=l.id;end_at:=l.ends_at;
 end if;
 insert into public.credit_grants(account_id,kind,license_id,quantity,starts_at,ends_at) values(o.account_id,'institution',lid,o.quantity,start_at,end_at) returning id into gid;
 insert into fc_private.institution_paid_grants(account_id,license_id,grant_id,offer_id,provider,payment_ref,paid_minor,currency,verified_at)
 values(o.account_id,lid,gid,i.id,o.provider,p_payment->>'paymentRef',o.amount_minor,o.currency,stamp);
 end if;
 insert into fc_private.payment_captures(order_id,provider,payment_ref,amount_minor,currency,paid_at,grant_id)
 values(o.id,o.provider,p_payment->>'paymentRef',o.amount_minor,o.currency,paid,gid) returning id into cid;
 insert into fc_private.payment_events(provider,event_ref,order_id,kind,payload_hash) values(o.provider,p_payment->>'eventRef',o.id,'capture',h);
 insert into fc_private.billing_documents(capture_id) values(cid);
 update fc_private.payment_orders set status='settled',license_id=lid,subscription_id=sid where id=o.id;
 insert into fc_private.audit_events(actor_id,account_id,event_code,outcome,request_id) values(o.requested_by,o.account_id,'payment.settled','success',o.request_id);
 return jsonb_build_object('status','settled','orderId',o.id);
end $$;
-- A verified refund event is not a request to move money. Partial refund freezes the affected grant for reconciliation.
create function public.fc_record_refund(p_refund jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o fc_private.payment_orders%rowtype; c fc_private.payment_captures%rowtype; old fc_private.payment_refunds%rowtype; evt fc_private.payment_events%rowtype; oid uuid; target uuid; amount bigint; total bigint; h text; reason text; is_base boolean;
begin
 if p_refund is null or jsonb_typeof(p_refund)<>'object' or octet_length(p_refund::text)>10000 then raise exception 'invalid refund';end if;
 oid:=(p_refund->>'orderId')::uuid;select account_id into target from fc_private.payment_orders where id=oid;
 if target is null then raise exception 'unknown order';end if;
 perform 1 from public.accounts where id=target for update;
 select * into o from fc_private.payment_orders where id=oid for update;
 select * into c from fc_private.payment_captures where order_id=oid for update;
 amount:=(p_refund->>'amountMinor')::bigint;
 if c.id is null or p_refund->>'provider' is distinct from c.provider or p_refund->>'paymentRef' is distinct from c.payment_ref or p_refund->>'currency' is distinct from c.currency or amount is null or amount<1 or amount>c.amount_minor or coalesce(length(btrim(p_refund->>'refundRef')),0) not between 1 and 255 or coalesce(length(btrim(p_refund->>'eventRef')),0) not between 1 and 255 then raise exception 'refund mismatch';end if;
 h:=encode(sha256(convert_to(p_refund::text,'UTF8')),'hex');
 select * into evt from fc_private.payment_events where provider=c.provider and event_ref=p_refund->>'eventRef';
 if found then if evt.order_id<>o.id or evt.kind<>'refund' or evt.payload_hash<>h then raise exception 'event collision';end if;return jsonb_build_object('status','duplicate');end if;
 select * into old from fc_private.payment_refunds where provider=c.provider and refund_ref=p_refund->>'refundRef';
 if found then
 if old.capture_id<>c.id or old.amount_minor<>amount then raise exception 'refund collision';end if;
 insert into fc_private.payment_events(provider,event_ref,order_id,kind,payload_hash) values(c.provider,p_refund->>'eventRef',o.id,'refund',h);
 return jsonb_build_object('status','duplicate');
 end if;
 select coalesce(sum(amount_minor),0)+amount into total from fc_private.payment_refunds where capture_id=c.id;
 if total>c.amount_minor then raise exception 'excess refund';end if;
 insert into fc_private.payment_refunds(capture_id,provider,refund_ref,amount_minor,currency) values(c.id,c.provider,p_refund->>'refundRef',amount,c.currency);
 insert into fc_private.payment_events(provider,event_ref,order_id,kind,payload_hash) values(c.provider,p_refund->>'eventRef',o.id,'refund',h);
 reason:=case when total=c.amount_minor then 'refunded' else 'refund_review' end;
 insert into fc_private.credit_holds(grant_id,reason) values(c.grant_id,reason) on conflict(grant_id) do update set reason=excluded.reason;
 is_base:=o.kind='license';
 if is_base then
 insert into fc_private.credit_holds(grant_id,reason) select g.id,'license_refunded' from public.credit_grants g where g.license_id=o.license_id and g.id<>c.grant_id on conflict(grant_id) do nothing;
 if total=c.amount_minor then update public.licenses set revoked_at=clock_timestamp() where id=o.license_id and revoked_at is null;end if;
 end if;
 update public.reviews set status='failed',finished_at=clock_timestamp() where account_id=o.account_id and status='reserved' and (grant_id=c.grant_id or (is_base and grant_id in (select id from public.credit_grants where license_id=o.license_id)));
 update fc_private.payment_orders set status=reason where id=o.id;
 insert into fc_private.audit_events(actor_id,account_id,event_code,outcome,request_id) values(o.requested_by,o.account_id,'payment.refund_recorded','success',o.request_id);
 return jsonb_build_object('status','refund-recorded');
end $$;
-- Freeze future spending, preserve completed reviews and financial history.
create or replace view public.active_grants with(security_invoker=true) as
 select g.* from public.credit_grants g join public.accounts a on a.id=g.account_id
 left join public.licenses l on l.id=g.license_id and l.account_id=g.account_id
 where g.starts_at<=now() and (g.ends_at is null or g.ends_at>now())
 and not exists(select 1 from fc_private.credit_holds h where h.grant_id=g.id)
 and ((a.kind='personal' and (g.kind='free' or (g.kind in ('purchase','monthly') and exists(select 1 from fc_private.individual_paid_cycles c where c.grant_id=g.id and c.account_id=g.account_id))))
 or (a.kind='institution' and g.kind='institution' and l.revoked_at is null and l.starts_at<=now() and l.ends_at>now() and exists(select 1 from fc_private.institution_paid_grants p where p.grant_id=g.id and p.account_id=a.id and p.license_id=l.id)));
revoke all on public.active_grants from public,anon,authenticated,service_role;
create function public.fc_my_payments(p_account uuid) returns table(order_id uuid,kind text,status text,amount_minor bigint,currency text,receipt_code uuid,paid_at timestamptz,refunded_minor bigint,fiscal_status text)
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.accounts a join auth.users u on u.id=a.owner_id join public.memberships m on m.account_id=a.id and m.user_id=u.id and m.role='admin' where a.id=p_account and a.owner_id=auth.uid() and u.email_confirmed_at is not null) then raise exception 'denied';end if;
 return query select o.id,o.kind,o.status,o.amount_minor,o.currency,c.receipt_code,c.paid_at,coalesce((select sum(f.amount_minor) from fc_private.payment_refunds f where f.capture_id=c.id),0)::bigint,b.status
 from fc_private.payment_orders o left join fc_private.payment_captures c on c.order_id=o.id left join fc_private.billing_documents b on b.capture_id=c.id
 where o.account_id=p_account order by o.created_at desc,o.id desc limit 100;
end $$;
revoke all on function public.fc_create_payment_order(uuid,uuid,text,uuid,uuid),public.fc_my_payments(uuid),public.fc_payment_order(uuid),public.fc_settle_payment(jsonb),public.fc_record_refund(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.fc_create_payment_order(uuid,uuid,text,uuid,uuid),public.fc_my_payments(uuid) to authenticated;
grant execute on function public.fc_payment_order(uuid),public.fc_settle_payment(jsonb),public.fc_record_refund(jsonb) to service_role;
commit;
