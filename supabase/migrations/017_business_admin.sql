-- Block 23: private commercial aggregate dashboard, disabled offer drafts.
begin;
create index fc_business_capture_date on fc_private.payment_captures(paid_at);
create index fc_business_refund_date on fc_private.payment_refunds(verified_at);
create index fc_business_review_finished on public.reviews(finished_at) where status in ('completed','failed');
create index fc_business_account_created on public.accounts(created_at);
create function public.fc_business_snapshot(p_days int default 30) returns jsonb
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz:=clock_timestamp(); start_day date; end_day date; start_at timestamptz; gross bigint; refunds bigint; nc bigint; nr bigint;
begin
 if not exists(select 1 from public.fc_staff_access() s where s.role='business_admin') then raise exception 'business access denied' using errcode='42501';end if;
 if p_days is null or p_days not in (7,30,90) then raise exception 'invalid period';end if;
 end_day:=(stamp at time zone 'America/Guayaquil')::date;start_day:=end_day-p_days+1;
 start_at:=start_day::timestamp at time zone 'America/Guayaquil';
 select coalesce(sum(c.amount_minor),0),count(*) into gross,nc from fc_private.payment_captures c where c.paid_at>=start_at and c.paid_at<=stamp;
 select coalesce(sum(r.amount_minor),0),count(*) into refunds,nr from fc_private.payment_refunds r where r.verified_at>=start_at and r.verified_at<=stamp;
 return jsonb_build_object('as_of',stamp,'days',p_days,'currency','USD','start_day',start_day,
 'customers',jsonb_build_object(
 'personal',(select count(*) from public.accounts where kind='personal'),
 'institution',(select count(*) from public.accounts where kind='institution'),
 'verified_users',(select count(*) from auth.users where email_confirmed_at is not null),
 'active_users',(select count(distinct r.user_id) from public.reviews r where r.status='completed' and r.finished_at between start_at and stamp),
 'active_institutions',(select count(distinct l.account_id) from public.licenses l join fc_private.institution_paid_grants p on p.license_id=l.id join fc_private.institution_offers o on o.id=p.offer_id and o.kind='license' where l.revoked_at is null and l.starts_at<=stamp and l.ends_at>stamp and not exists(select 1 from fc_private.credit_holds h where h.grant_id=p.grant_id)),
 'new_personal',(select count(*) from public.accounts where kind='personal' and created_at between start_at and stamp),
 'new_institution',(select count(*) from public.accounts where kind='institution' and created_at between start_at and stamp),
 'paying_personal',(select count(distinct o.account_id) from fc_private.payment_captures c join fc_private.payment_orders o on o.id=c.order_id where o.kind in ('purchase','monthly') and c.paid_at between start_at and stamp),
 'free_review_users',(select count(distinct r.account_id) from public.reviews r join public.credit_grants g on g.id=r.grant_id where g.kind='free' and r.status='completed' and r.finished_at between start_at and stamp),
 'converted_personal',(select count(distinct o.account_id) from fc_private.payment_captures c join fc_private.payment_orders o on o.id=c.order_id where o.kind in ('purchase','monthly') and c.paid_at between start_at and stamp and exists(select 1 from public.reviews r join public.credit_grants g on g.id=r.grant_id where r.account_id=o.account_id and g.kind='free' and r.status='completed' and r.finished_at>=start_at and r.finished_at<=c.paid_at))),
 'reviews',jsonb_build_object(
 'completed',(select count(*) from public.reviews where status='completed' and finished_at between start_at and stamp),
 'failed',(select count(*) from public.reviews where status='failed' and finished_at between start_at and stamp),
 'reserved',(select count(*) from public.reviews where status='reserved' and created_at>stamp-interval '30 minutes'),
 'free_completed',(select count(*) from public.reviews r join public.credit_grants g on g.id=r.grant_id where r.status='completed' and r.finished_at between start_at and stamp and g.kind='free'),
 'paid_completed',(select count(*) from public.reviews r join public.credit_grants g on g.id=r.grant_id where r.status='completed' and r.finished_at between start_at and stamp and g.kind<>'free')),
 'finance',jsonb_build_object('captured_minor',gross,'refunded_minor',refunds,'net_minor',gross-refunds,'captures',nc,'refunds',nr,'costs_minor',null,'profit_minor',null),
 'products',(select jsonb_agg(to_jsonb(x) order by x.kind) from (select k.kind,count(c.id) captures,coalesce(sum(c.amount_minor),0) captured_minor from (values('purchase'),('monthly'),('license'),('topup')) k(kind) left join fc_private.payment_orders o on o.kind=k.kind left join fc_private.payment_captures c on c.order_id=o.id and c.paid_at between start_at and stamp group by k.kind)x),
 'series',(select jsonb_agg(jsonb_build_object('day',d.day,'captured_minor',coalesce(c.total,0),'refunded_minor',coalesce(r.total,0)) order by d.day) from (select start_day+i day from generate_series(0,p_days-1)i)d left join (select (paid_at at time zone 'America/Guayaquil')::date day,sum(amount_minor) total from fc_private.payment_captures where paid_at between start_at and stamp group by 1)c on c.day=d.day left join (select (verified_at at time zone 'America/Guayaquil')::date day,sum(amount_minor) total from fc_private.payment_refunds where verified_at between start_at and stamp group by 1)r on r.day=d.day),
 'subscriptions',coalesce((select jsonb_agg(to_jsonb(x) order by x.status) from (select case when s.status in ('active','cancel_at_period_end') and not exists(select 1 from fc_private.individual_paid_cycles c where c.subscription_id=s.id and c.starts_at<=stamp and c.ends_at>stamp and not exists(select 1 from fc_private.credit_holds h where h.grant_id=c.grant_id)) then 'no_current_paid_cycle' else s.status end status,count(*) count from fc_private.individual_subscriptions s group by 1)x),'[]'::jsonb),
 'licenses',coalesce((select jsonb_agg(to_jsonb(x) order by x.status) from (select case when l.revoked_at is not null then 'revoked' when exists(select 1 from fc_private.institution_paid_grants p join fc_private.institution_offers o on o.id=p.offer_id and o.kind='license' join fc_private.credit_holds h on h.grant_id=p.grant_id where p.license_id=l.id) then 'held' when l.ends_at<=stamp then 'expired' when l.starts_at>stamp then 'scheduled' else 'active' end status,count(*) count from public.licenses l where exists(select 1 from fc_private.institution_paid_grants p join fc_private.institution_offers o on o.id=p.offer_id and o.kind='license' where p.license_id=l.id) group by 1)x),'[]'::jsonb),
 'expiring',coalesce((select jsonb_agg(to_jsonb(x) order by x.ends_at) from (select a.name,l.term_months,l.ends_at from public.licenses l join public.accounts a on a.id=l.account_id where l.revoked_at is null and l.starts_at<=stamp and l.ends_at>stamp and l.ends_at<=stamp+interval '30 days' and exists(select 1 from fc_private.institution_paid_grants p join fc_private.institution_offers o on o.id=p.offer_id and o.kind='license' where p.license_id=l.id and not exists(select 1 from fc_private.credit_holds h where h.grant_id=p.grant_id)) order by l.ends_at,l.id limit 50)x),'[]'::jsonb),
 'orders',coalesce((select jsonb_agg(to_jsonb(x) order by x.status) from (select case when o.status='pending' and o.expires_at<=stamp then 'expired_pending' else o.status end status,count(*) count from fc_private.payment_orders o where o.created_at between start_at and stamp group by 1)x),'[]'::jsonb),
 'billing',coalesce((select jsonb_agg(to_jsonb(x) order by x.status) from (select b.status,count(*) count from fc_private.billing_documents b join fc_private.payment_captures c on c.id=b.capture_id where c.paid_at between start_at and stamp group by b.status)x),'[]'::jsonb),
 'offers',coalesce((select jsonb_agg(to_jsonb(x) order by x.scope,x.code,x.version desc) from (select * from (select id,'personal'::text scope,code,version,kind,quantity,price_minor,enabled from fc_private.individual_offers union all select id,'institution'::text scope,code,version,kind,quantity,price_minor,enabled from fc_private.institution_offers) all_offers order by enabled desc,scope,code,version desc limit 100)x),'[]'::jsonb));
end $$;
-- Drafts are NEVER enabled by this endpoint; each version remains immutable.
create function public.fc_business_offer_draft(p_draft jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare sc text; cd text; k text; q int; price bigint; terms text; validity int; term int; v int; new_id uuid;
begin
 if not exists(select 1 from public.fc_staff_access() s where s.role='business_admin') then raise exception 'business access denied' using errcode='42501';end if;
 if p_draft is null or jsonb_typeof(p_draft)<>'object' or octet_length(p_draft::text)>5000 then raise exception 'invalid draft';end if;
 sc:=p_draft->>'scope';cd:=p_draft->>'code';k:=p_draft->>'kind';q:=(p_draft->>'quantity')::int;price:=(p_draft->>'price_minor')::bigint;terms:=btrim(p_draft->>'terms_ref');validity:=(p_draft->>'validity_days')::int;term:=(p_draft->>'term_months')::int;
 if sc is null or sc not in ('personal','institution') or cd is null or cd !~ '^[a-z][a-z0-9_-]{1,49}$' or q is null or price is null or k is null or terms is null then raise exception 'invalid draft';end if;
 perform pg_advisory_xact_lock(hashtextextended('fc.offer.'||sc||'.'||cd,0));
 if sc='personal' then
 if term is not null or k not in ('purchase','monthly') then raise exception 'invalid personal draft';end if;
 select coalesce(max(version),0)+1 into v from fc_private.individual_offers where code=cd;
 insert into fc_private.individual_offers(code,version,kind,quantity,price_minor,terms_ref,validity_days,enabled) values(cd,v,k,q,price,terms,validity,false) returning id into new_id;
 else
 if validity is not null or k not in ('license','topup') then raise exception 'invalid institution draft';end if;
 select coalesce(max(version),0)+1 into v from fc_private.institution_offers where code=cd;
 insert into fc_private.institution_offers(code,version,kind,quantity,price_minor,terms_ref,term_months,enabled) values(cd,v,k,q,price,terms,term,false) returning id into new_id;
 end if;
 insert into fc_private.audit_events(actor_id,event_code,outcome,request_id) values(auth.uid(),'business.offer.draft','success',new_id);
 return new_id;
end $$;
create function public.fc_business_pause_offer(p_scope text,p_offer uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.fc_staff_access() s where s.role='business_admin') then raise exception 'business access denied' using errcode='42501';end if;
 if p_scope='personal' then update fc_private.individual_offers set enabled=false where id=p_offer;
 elsif p_scope='institution' then update fc_private.institution_offers set enabled=false where id=p_offer;
 else raise exception 'invalid scope';end if;
 if not found then return false;end if;
 insert into fc_private.audit_events(actor_id,event_code,outcome,request_id) values(auth.uid(),'business.offer.pause','success',p_offer);
 return true;
end $$;
revoke all on function public.fc_business_snapshot(int),public.fc_business_offer_draft(jsonb),public.fc_business_pause_offer(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.fc_business_snapshot(int),public.fc_business_offer_draft(jsonb),public.fc_business_pause_offer(text,uuid) to authenticated;
commit;
