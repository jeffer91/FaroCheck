-- Block 12: authoritative source evidence resolved again under current review authorization.
begin;
create function public.fc_verify_memory_evidence(p_job uuid,p_token uuid,p_keys jsonb)
returns table(document_id uuid,scope text,title text,source_url text,ordinal int,start_char int,end_char int,body text)
language plpgsql security definer set search_path='' as $$
declare tenant uuid; tenant_kind text; expected int; actual int;
begin
 if p_token is null or p_keys is null or jsonb_typeof(p_keys)<>'array' then raise exception 'invalid evidence request';end if;
 expected:=jsonb_array_length(p_keys);
 if expected>200 then raise exception 'evidence limit';end if;
 select j.account_id,a.kind into tenant,tenant_kind
 from fc_private.core_jobs j join public.reviews r on r.id=j.review_id and r.account_id=j.account_id
 join public.accounts a on a.id=j.account_id
 join public.memberships m on m.account_id=r.account_id and m.user_id=r.user_id
 join auth.users u on u.id=r.user_id
 where j.id=p_job and j.kind='review' and j.status='running' and j.lease_token=p_token
 and j.lease_until>clock_timestamp() and r.status='reserved' and r.created_at>clock_timestamp()-interval '30 minutes'
 and u.email_confirmed_at is not null;
 if not found then raise exception 'review job not authorized' using errcode='42501';end if;
 if tenant_kind='institution' and not exists(select 1 from public.licenses l where l.account_id=tenant and l.revoked_at is null and l.starts_at<=clock_timestamp() and l.ends_at>clock_timestamp()) then raise exception 'license inactive' using errcode='42501';end if;
 -- Reject duplicate requests; re-read exact stored fragments with provenance and live scope.
 if (select count(distinct (k.document_id,k.ordinal)) from jsonb_to_recordset(p_keys) as k(document_id uuid,ordinal int))<>expected then raise exception 'duplicate evidence';end if;
 return query select d.id,d.scope,d.title,d.source_url,c.ordinal,c.start_char,c.end_char,c.body
 from jsonb_to_recordset(p_keys) as k(document_id uuid,ordinal int)
 join fc_private.memory_chunks c on c.document_id=k.document_id and c.ordinal=k.ordinal
 join fc_private.memory_documents d on d.id=c.document_id
 join public.file_assets f on f.id=d.asset_id
 where d.active and f.lifecycle='available' and (f.expires_at is null or f.expires_at>clock_timestamp())
 and ((d.scope='global' and d.account_id is null and f.bucket_id='fc-global-sources' and f.account_id is null and f.source_url=d.source_url and f.reuse_rights=d.reuse_rights)
 or (tenant_kind='institution' and d.scope='institution' and d.account_id=tenant and f.account_id=tenant and f.bucket_id='fc-institution-memory'))
 and c.body_sha256=encode(sha256(convert_to(c.body,'UTF8')),'hex')
 order by d.id,c.ordinal;
 get diagnostics actual=row_count;
 if actual<>expected then raise exception 'evidence unavailable' using errcode='42501';end if;
end $$;
revoke all on function public.fc_verify_memory_evidence(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fc_verify_memory_evidence(uuid,uuid,jsonb) to service_role;
commit;
