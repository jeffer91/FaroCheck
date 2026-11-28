-- Block 15: release gate, private report registry, atomic completion.
begin;
create table fc_private.report_releases(
 id uuid primary key default gen_random_uuid(), enabled boolean not null default false,
 similarity_method text not null, semantic_revision text not null check(semantic_revision ~ '^[a-f0-9]{64}$'),
 ai_revision text not null check(ai_revision ~ '^[a-f0-9]{64}$'), approval_ref text not null check(length(btrim(approval_ref))>0),
 approved_at timestamptz not null default now()
);
create unique index fc_one_report_release on fc_private.report_releases(enabled) where enabled;
create table fc_private.report_issues(
 review_id uuid primary key references public.reviews(id),
 verification_code uuid not null unique default gen_random_uuid(),
 issued_at timestamptz not null default now(),
 release_id uuid references fc_private.report_releases(id),
 pdf_asset uuid unique references public.file_assets(id),
 xlsx_asset uuid unique references public.file_assets(id),
 check((release_id is null and pdf_asset is null and xlsx_asset is null) or (release_id is not null and pdf_asset is not null and xlsx_asset is not null and pdf_asset<>xlsx_asset))
);
alter table fc_private.report_releases enable row level security;
alter table fc_private.report_issues enable row level security;
revoke all on fc_private.report_releases,fc_private.report_issues from public,anon,authenticated,service_role;
-- Trusted worker obtains stable code and time; no active release initially.
create function public.fc_prepare_report(p_job uuid,p_token uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare j fc_private.core_jobs%rowtype; r fc_private.report_releases%rowtype; i fc_private.report_issues%rowtype;
begin
 select * into j from fc_private.core_jobs where id=p_job and kind='review' and status='running' and lease_token=p_token and lease_until>clock_timestamp() for update;
 if not found then raise exception 'lease denied';end if;
 if exists(select 1 from public.reviews where id=j.review_id and status='completed') and exists(select 1 from fc_private.report_issues where review_id=j.review_id and release_id is not null) then return jsonb_build_object('completed',true);end if;
 perform public.fc_verify_memory_evidence(p_job,p_token,'[]'::jsonb);
 select * into r from fc_private.report_releases where enabled and approved_at<=clock_timestamp();
 if not found then return '{}'::jsonb;end if;
 insert into fc_private.report_issues(review_id) values(j.review_id) on conflict(review_id) do nothing;
 select * into i from fc_private.report_issues where review_id=j.review_id;
 return jsonb_build_object('verificationCode',i.verification_code,'issuedAt',i.issued_at,'release',jsonb_build_object('approved',true,'id',r.id,'similarityMethod',r.similarity_method,'semanticRevision',r.semantic_revision,'aiRevision',r.ai_revision));
end $$;
-- Stage both files privately with pending lifecycle; trusted storage adapter must check bytes/hash and object existence.
-- Only this transaction can make them available and consume the reserved review.
create function public.fc_publish_report(p_job uuid,p_token uuid,p_report jsonb,p_pdf uuid,p_xlsx uuid)
returns text language plpgsql security definer set search_path='' as $$
declare j fc_private.core_jobs%rowtype; r public.reviews%rowtype; rel fc_private.report_releases%rowtype; i fc_private.report_issues%rowtype; ct int; evidence_batch jsonb;
begin
 select * into j from fc_private.core_jobs where id=p_job and kind='review' and status='running' and lease_token=p_token and lease_until>clock_timestamp() for update;
 if not found then raise exception 'lease denied';end if;
 perform 1 from public.accounts where id=j.account_id for update;
 select * into r from public.reviews where id=j.review_id and account_id=j.account_id for update;
 if not found then raise exception 'review missing';end if;
 select * into i from fc_private.report_issues where review_id=r.id for update;
 if not found then raise exception 'report not prepared';end if;
 if r.status='completed' and i.release_id is not null then return 'completed';end if;
 perform public.fc_verify_memory_evidence(p_job,p_token,'[]'::jsonb);
 if p_report is null or jsonb_typeof(p_report)<>'object' or octet_length(p_report::text)>15000000 or p_report->>'reviewId' is distinct from r.id::text
 or p_report->>'verificationCode' is distinct from i.verification_code::text
 or p_report->>'language' is null or p_report->>'language' not in ('es','en','pt')
 or jsonb_typeof(p_report->'similarityPercent') is distinct from 'number'
 or jsonb_typeof(p_report->'aiPercent') is distinct from 'number'
 or (p_report->>'similarityPercent')::numeric not between 0 and 100 or (p_report->>'aiPercent')::numeric not between 0 and 100
 or jsonb_typeof(p_report->'totalWords') is distinct from 'number' or (p_report->>'totalWords')::numeric<100
 or jsonb_typeof(p_report->'sources') is distinct from 'array' or jsonb_typeof(p_report->'exactEvidence') is distinct from 'array'
 or jsonb_typeof(p_report->'semanticEvidence') is distinct from 'array' or jsonb_typeof(p_report->'aiFragments') is distinct from 'array'
 or jsonb_array_length(p_report->'exactEvidence')>3000 or jsonb_array_length(p_report->'semanticEvidence')>1000 or jsonb_array_length(p_report->'sources')>200 or jsonb_array_length(p_report->'aiFragments')>400
 or jsonb_array_length(p_report->'aiFragments')=0 or p_report#>>'{scope,sourceCoverage}' is distinct from 'validated-authorized-sources'
 then raise exception 'invalid report';end if;
 select * into rel from fc_private.report_releases where enabled and id=(p_report->>'releaseId')::uuid and approved_at<=clock_timestamp() for share;
 if not found or p_report#>>'{methods,exact}' is distinct from rel.similarity_method or p_report#>>'{methods,semanticRevision}' is distinct from rel.semantic_revision or p_report#>>'{methods,aiRevision}' is distinct from rel.ai_revision then raise exception 'release denied';end if;
 -- Resolve all matched source chunks again under current authorization.
 for evidence_batch in
 select jsonb_agg(k order by rn) from (
 select k,row_number() over(order by k::text) rn from (
 select distinct jsonb_build_object('document_id',x->>'documentId','ordinal',(x->>'sourceChunk')::int) k
 from jsonb_array_elements((p_report->'exactEvidence')||(p_report->'semanticEvidence')) x
 ) q
 ) ordered group by (rn-1)/200
 loop
 perform public.fc_verify_memory_evidence(p_job,p_token,evidence_batch);
 end loop;
 if p_pdf is null or p_xlsx is null or p_pdf=p_xlsx then raise exception 'two report assets required';end if;
 perform 1 from public.file_assets f where f.id in (p_pdf,p_xlsx) order by f.id for update;
 select count(*) into ct from public.file_assets f
 where f.id in (p_pdf,p_xlsx) and f.review_id=r.id and f.account_id=r.account_id and f.bucket_id='fc-review-reports'
 and f.lifecycle='pending' and f.sha256 is not null and (f.expires_at is null or f.expires_at>clock_timestamp())
 and ((f.id=p_pdf and f.mime_type='application/pdf') or (f.id=p_xlsx and f.mime_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
 if ct<>2 then raise exception 'invalid report assets';end if;
 if j.lease_until<=clock_timestamp() or r.created_at<=clock_timestamp()-interval '30 minutes' then raise exception 'expired publication';end if;
 insert into public.review_results(review_id,similarity,ai_estimate) values(r.id,
 jsonb_build_object('percent',p_report->'similarityPercent','matchedWords',p_report->'matchedWords','totalWords',p_report->'totalWords','semanticFlaggedWords',p_report->'semanticFlaggedWords'),
 jsonb_build_object('percent',p_report->'aiPercent','flaggedWords',p_report->'aiFlaggedWords','totalWords',p_report->'totalWords'));
 update public.file_assets set lifecycle='available' where id in (p_pdf,p_xlsx);
 update fc_private.report_issues set release_id=rel.id,pdf_asset=p_pdf,xlsx_asset=p_xlsx where review_id=r.id;
 update public.reviews set status='completed',finished_at=clock_timestamp() where id=r.id;
 return 'completed';
end $$;
-- Disable the old success path, preserving queue failure reconciliation.
create or replace function public.finish_review(p_review uuid,p_success boolean,p_similarity jsonb default null,p_ai jsonb default null) returns text language plpgsql security definer set search_path='' as $$
declare a uuid; r public.reviews%rowtype;
begin
 if p_success is distinct from false then raise exception 'use validated report publication';end if;
 select account_id into a from public.reviews where id=p_review;
 if not found then raise exception 'review not found';end if;
 perform 1 from public.accounts where id=a for update;
 select * into r from public.reviews where id=p_review for update;
 if r.status<>'reserved' then return r.status;end if;
 update public.reviews set status='failed',finished_at=clock_timestamp() where id=p_review;return 'failed';
end $$;
revoke insert,update,delete,truncate on public.reviews,public.review_results from service_role;
-- Verification requires authenticated owner; no public report existence or score oracle.
create function public.fc_verify_report_code(p_code uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from fc_private.report_issues i join public.reviews r on r.id=i.review_id
 where i.verification_code=p_code and i.release_id is not null and r.status='completed' and r.user_id=auth.uid()
 and public.fc_can_download_report(i.pdf_asset) and public.fc_can_download_report(i.xlsx_asset))
$$;
revoke all on function public.fc_prepare_report(uuid,uuid),public.fc_publish_report(uuid,uuid,jsonb,uuid,uuid),public.fc_verify_report_code(uuid) from public,anon,authenticated;
grant execute on function public.fc_prepare_report(uuid,uuid),public.fc_publish_report(uuid,uuid,jsonb,uuid,uuid) to service_role;
grant execute on function public.fc_verify_report_code(uuid) to authenticated;
commit;
