-- Bloque 02: almacenamiento privado. Dedicated FaroCheck project only.
-- Limits are provisional infrastructure safety caps, not commercial plan limits.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('fc-review-inputs','fc-review-inputs',false,20971520,array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain']),
 ('fc-review-reports','fc-review-reports',false,20971520,array['application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']),
 ('fc-institution-memory','fc-institution-memory',false,20971520,array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','application/json']),
 ('fc-global-sources','fc-global-sources',false,20971520,array['application/pdf','text/plain','application/json','text/html']);
-- Defense in depth against any existing permissive client policy. Backend issues narrowly scoped signed URLs after checking authorization.
create policy fc_private_buckets_server_only on storage.objects as restrictive for all to anon,authenticated
 using(bucket_id not in ('fc-review-inputs','fc-review-reports','fc-institution-memory','fc-global-sources'))
 with check(bucket_id not in ('fc-review-inputs','fc-review-reports','fc-institution-memory','fc-global-sources'));
alter table public.reviews add constraint reviews_id_account_unique unique(id,account_id);
create table public.file_assets (
 id uuid primary key default gen_random_uuid(),
 account_id uuid references public.accounts(id),
 review_id uuid,
 bucket_id text not null references storage.buckets(id),
 object_key text not null,
 mime_type text not null,
 size_bytes bigint not null check(size_bytes between 1 and 20971520),
 sha256 text check(sha256 is null or sha256 ~ '^[a-f0-9]{64}$'),
 source_url text,
 reuse_rights text,
 lifecycle text not null default 'pending' check(lifecycle in ('pending','available','deletion_pending','deleted','failed')),
 created_at timestamptz not null default now(),
 expires_at timestamptz,
 deleted_at timestamptz,
 unique(bucket_id,object_key),
 foreign key(review_id,account_id) references public.reviews(id,account_id),
 check(expires_at is null or expires_at>created_at),
 check((lifecycle='deleted')=(deleted_at is not null)),
 check(
 (bucket_id in ('fc-review-inputs','fc-review-reports') and account_id is not null and review_id is not null and source_url is null and reuse_rights is null)
 or (bucket_id='fc-institution-memory' and account_id is not null and review_id is null and source_url is null and reuse_rights is null)
 or (bucket_id='fc-global-sources' and account_id is null and review_id is null and source_url is not null and length(trim(source_url))>0 and reuse_rights is not null and length(trim(reuse_rights))>0)
 ),
 check(object_key like (case when account_id is null then 'global/' else account_id::text||'/' end)||'%')
);
create index fc_assets_account on public.file_assets(account_id,created_at);
create index fc_assets_review on public.file_assets(review_id);
create index fc_assets_expiry on public.file_assets(expires_at) where lifecycle='available' and expires_at is not null;
alter table public.file_assets enable row level security;
revoke all on public.file_assets from public,anon,authenticated;
grant select,insert,update,delete on public.file_assets to service_role;
-- Ensure private institutional storage cannot attach to an individual account.
create function public.fc_validate_asset_scope() returns trigger language plpgsql set search_path='' as $$
begin
 if new.bucket_id='fc-institution-memory' and not exists(select 1 from public.accounts a where a.id=new.account_id and a.kind='institution') then
 raise exception 'institution account required';
 end if;
 return new;
end $$;
revoke all on function public.fc_validate_asset_scope() from public,anon,authenticated;
create trigger fc_asset_scope before insert or update on public.file_assets for each row execute function public.fc_validate_asset_scope();
commit;
