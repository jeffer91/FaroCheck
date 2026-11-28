-- Block 17: owner-only dashboard history. No object paths or other users' reports.
begin;
create function public.fc_my_review_history(p_account uuid,p_status text default 'all',p_offset int default 0)
returns table(id uuid,status text,created_at timestamptz,similarity_percent numeric,ai_percent numeric,pdf_available boolean,xlsx_available boolean)
language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('all','reserved','completed','failed','expired') or p_offset is null or p_offset not between 0 and 100000 then raise exception 'invalid filter';end if;
 if auth.uid() is null or not exists(select 1 from public.memberships m join auth.users u on u.id=m.user_id where m.account_id=p_account and m.user_id=auth.uid() and u.email_confirmed_at is not null) then raise exception 'account denied' using errcode='42501';end if;
 return query
 select r.id,s.effective_status,r.created_at,
 case when r.status='completed' then (rr.similarity->>'percent')::numeric else null end,
 case when r.status='completed' then (rr.ai_estimate->>'percent')::numeric else null end,
 coalesce(public.fc_can_download_report(i.pdf_asset),false),
 coalesce(public.fc_can_download_report(i.xlsx_asset),false)
 from public.reviews r
 cross join lateral(select case when r.status='reserved' and r.created_at<=clock_timestamp()-interval '30 minutes' then 'expired' else r.status end effective_status) s
 left join public.review_results rr on rr.review_id=r.id
 left join fc_private.report_issues i on i.review_id=r.id and i.release_id is not null
 where r.account_id=p_account and r.user_id=auth.uid() and (p_status='all' or s.effective_status=p_status)
 order by r.created_at desc,r.id desc offset p_offset limit 21;
end $$;
create index fc_owner_history on public.reviews(account_id,user_id,created_at desc,id desc);
-- Owner authorization resolves only the issued file ID, not a caller-supplied storage key.
create function public.fc_my_report_asset(p_review uuid,p_format text) returns uuid
language plpgsql security definer set search_path='' as $$
declare asset uuid;
begin
 if p_format is null or p_format not in ('pdf','xlsx') then return null;end if;
 select case when p_format='pdf' then i.pdf_asset else i.xlsx_asset end into asset
 from fc_private.report_issues i join public.reviews r on r.id=i.review_id
 where i.review_id=p_review and i.release_id is not null and r.user_id=auth.uid() and r.status='completed';
 if asset is null or not public.fc_can_download_report(asset) then return null;end if;
 return asset;
end $$;
revoke all on function public.fc_my_review_history(uuid,text,int),public.fc_my_report_asset(uuid,text) from public,anon,authenticated;
grant execute on function public.fc_my_review_history(uuid,text,int),public.fc_my_report_asset(uuid,text) to authenticated;
commit;
