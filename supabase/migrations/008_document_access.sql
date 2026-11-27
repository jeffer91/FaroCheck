-- Block 11: private asset resolution scoped to an active review or approved learning job.
begin;
create function public.fc_document_asset(p_job uuid,p_token uuid,p_asset uuid default null)
returns table(id uuid,bucket_id text,object_key text,mime_type text,size_bytes bigint,sha256 text)
language plpgsql security definer set search_path='' as $$
declare j fc_private.core_jobs%rowtype;
begin
 select * into j from fc_private.core_jobs q where q.id=p_job and q.status='running' and q.lease_token=p_token and q.lease_until>clock_timestamp();
 if not found then return;end if;
 if j.kind='review' then
 if p_asset is not null or not exists(
 select 1 from public.reviews r join public.memberships m on m.account_id=r.account_id and m.user_id=r.user_id
 join auth.users u on u.id=r.user_id join public.accounts ac on ac.id=r.account_id
 where r.id=j.review_id and r.account_id=j.account_id and r.status='reserved'
 and r.created_at>clock_timestamp()-interval '30 minutes' and u.email_confirmed_at is not null
 and (ac.kind='personal' or exists(select 1 from public.licenses l where l.account_id=ac.id and l.revoked_at is null and l.starts_at<=clock_timestamp() and l.ends_at>clock_timestamp()))) then return;end if;
 if (select count(*) from public.file_assets a where a.review_id=j.review_id and a.account_id=j.account_id and a.bucket_id='fc-review-inputs' and a.lifecycle='available')<>1 then return;end if;
 return query select a.id,a.bucket_id,a.object_key,a.mime_type,a.size_bytes,a.sha256 from public.file_assets a
 where a.review_id=j.review_id and a.account_id=j.account_id and a.bucket_id='fc-review-inputs' and a.lifecycle='available'
 and a.sha256 is not null and (a.expires_at is null or a.expires_at>clock_timestamp());
 elsif j.kind='learning' then
 if p_asset is null or not public.fc_learning_guard(p_job,p_token) then return;end if;
 return query select a.id,a.bucket_id,a.object_key,a.mime_type,a.size_bytes,a.sha256
 from public.file_assets a join fc_private.learning_candidates c on c.asset_id=a.id
 join fc_private.learning_candidate_topics t on t.candidate_id=c.id and t.topic=j.topic
 where a.id=p_asset and a.bucket_id='fc-global-sources' and a.account_id is null and a.lifecycle='available' and a.sha256 is not null
 and (a.expires_at is null or a.expires_at>clock_timestamp()) and c.state='approved' and c.approved_at<=clock_timestamp()
 and a.source_url=c.source_url and a.reuse_rights=c.license_code;
 end if;
end $$;
revoke all on function public.fc_document_asset(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.fc_document_asset(uuid,uuid,uuid) to service_role;
commit;
