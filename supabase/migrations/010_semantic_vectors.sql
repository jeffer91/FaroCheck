-- Block 13: pgvector, private embeddings, revision-bound evidence. Dedicated project only.
begin;
create schema if not exists extensions;
create extension if not exists vector with schema extensions;
-- If vector was installed elsewhere, stop instead of silently using an untrusted search path.
do $$ begin if not exists(select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='vector' and n.nspname='extensions') then raise exception 'vector extension must use extensions schema';end if;end $$;
create table fc_private.semantic_models(
 revision text primary key check(revision ~ '^[a-f0-9]{64}$'),
 model_id text not null check(model_id='multilingual-e5-small'),
 enabled boolean not null default false,
 license_ref text not null check(length(btrim(license_ref))>0),
 created_at timestamptz not null default now()
);
create table fc_private.semantic_vectors(
 document_id uuid not null,
 ordinal int not null,
 revision text not null references fc_private.semantic_models(revision),
 body_sha256 text not null check(body_sha256 ~ '^[a-f0-9]{64}$'),
 scope text not null check(scope in ('global','institution')),
 account_id uuid references public.accounts(id),
 embedding extensions.vector(384) not null,
 created_at timestamptz not null default now(),
 primary key(document_id,ordinal,revision),
 foreign key(document_id,ordinal) references fc_private.memory_chunks(document_id,ordinal) on delete cascade,
 check((scope='global' and account_id is null) or (scope='institution' and account_id is not null))
);
create index fc_semantic_global_hnsw on fc_private.semantic_vectors using hnsw (embedding extensions.vector_cosine_ops) where scope='global';
create index fc_semantic_tenant on fc_private.semantic_vectors(account_id,revision) where scope='institution';
alter table fc_private.semantic_models enable row level security;
alter table fc_private.semantic_vectors enable row level security;
revoke all on fc_private.semantic_models,fc_private.semantic_vectors from public,anon,authenticated,service_role;
-- Server-only index worker. Operator must authorize indexing and provision model revision.
create function public.fc_semantic_index_input(p_document uuid)
returns table(document_id uuid,ordinal int,body text,body_sha256 text)
language sql security definer set search_path='' as $$
 select c.document_id,c.ordinal,c.body,c.body_sha256 from fc_private.memory_chunks c
 join fc_private.memory_documents d on d.id=c.document_id join public.file_assets f on f.id=d.asset_id
 where d.id=p_document and d.active and f.lifecycle='available' and (f.expires_at is null or f.expires_at>clock_timestamp())
 and ((d.scope='global' and f.bucket_id='fc-global-sources' and f.account_id is null and f.source_url=d.source_url and f.reuse_rights=d.reuse_rights)
 or (d.scope='institution' and f.bucket_id='fc-institution-memory' and f.account_id=d.account_id))
 and c.body_sha256=encode(sha256(convert_to(c.body,'UTF8')),'hex') order by c.ordinal
$$;
create function public.fc_semantic_index_put(p_document uuid,p_ordinal int,p_hash text,p_revision text,p_vector jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare c record; v extensions.vector(384);
begin
 if p_vector is null or jsonb_typeof(p_vector)<>'array' then raise exception 'invalid vector';end if;
 if jsonb_array_length(p_vector)<>384 then raise exception 'vector dimension';end if;
 if not exists(select 1 from fc_private.semantic_models where revision=p_revision and enabled) then return false;end if;
 v:=(p_vector::text)::extensions.vector(384);
 if extensions.vector_norm(v)<0.99 or extensions.vector_norm(v)>1.01 then raise exception 'invalid vector norm';end if;
 select d.scope,d.account_id into c from fc_private.memory_documents d join public.file_assets f on f.id=d.asset_id
 join fc_private.memory_chunks ch on ch.document_id=d.id and ch.ordinal=p_ordinal
 where d.id=p_document and d.active and ch.body_sha256=p_hash and ch.body_sha256=encode(sha256(convert_to(ch.body,'UTF8')),'hex')
 and f.lifecycle='available' and (f.expires_at is null or f.expires_at>clock_timestamp())
 and ((d.scope='global' and f.bucket_id='fc-global-sources' and f.account_id is null and f.source_url=d.source_url and f.reuse_rights=d.reuse_rights)
 or (d.scope='institution' and f.bucket_id='fc-institution-memory' and f.account_id=d.account_id))
 for update of d;
 if not found then return false;end if;
 insert into fc_private.semantic_vectors(document_id,ordinal,revision,body_sha256,scope,account_id,embedding)
 values(p_document,p_ordinal,p_revision,p_hash,c.scope,c.account_id,v)
 on conflict(document_id,ordinal,revision) do update set embedding=excluded.embedding,body_sha256=excluded.body_sha256;
 return true;
end $$;
create function public.fc_semantic_search(p_job uuid,p_token uuid,p_revision text,p_vector jsonb,p_limit int default 5)
returns table(document_id uuid,ordinal int,score double precision)
language plpgsql security definer set search_path='' as $$
declare tenant uuid; tenant_kind text; v extensions.vector(384);
begin
 if p_limit is null or p_limit not between 1 and 20 or p_vector is null or jsonb_typeof(p_vector)<>'array' then raise exception 'invalid query';end if;
 if jsonb_array_length(p_vector)<>384 then raise exception 'invalid dimension';end if;
 if not exists(select 1 from fc_private.semantic_models where revision=p_revision and enabled) then raise exception 'model inactive';end if;
 v:=(p_vector::text)::extensions.vector(384);
 if extensions.vector_norm(v)<0.99 or extensions.vector_norm(v)>1.01 then raise exception 'invalid vector norm';end if;
 -- Reuse current job authorization including membership and institutional license checks.
 perform public.fc_verify_memory_evidence(p_job,p_token,'[]'::jsonb);
 select j.account_id,a.kind into tenant,tenant_kind from fc_private.core_jobs j join public.accounts a on a.id=j.account_id
 where j.id=p_job and j.kind='review' and j.status='running' and j.lease_token=p_token and j.lease_until>clock_timestamp();
 if not found then raise exception 'review denied' using errcode='42501';end if;
 -- Global approximate search and separate tenant-scoped search; only candidate IDs leave RPC.
 return query
 with global_hits as (
 select s.document_id,s.ordinal,s.embedding operator(extensions.<=>) v as distance
 from fc_private.semantic_vectors s join fc_private.memory_documents d on d.id=s.document_id
 join fc_private.memory_chunks c on c.document_id=s.document_id and c.ordinal=s.ordinal
 join public.file_assets f on f.id=d.asset_id
 where s.scope='global' and s.account_id is null and s.revision=p_revision and d.scope='global' and d.active
 and c.body_sha256=s.body_sha256 and f.bucket_id='fc-global-sources' and f.account_id is null and f.lifecycle='available'
 and f.source_url=d.source_url and f.reuse_rights=d.reuse_rights and (f.expires_at is null or f.expires_at>clock_timestamp())
 order by s.embedding operator(extensions.<=>) v limit p_limit
 ), tenant_hits as (
 select s.document_id,s.ordinal,s.embedding operator(extensions.<=>) v as distance
 from fc_private.semantic_vectors s join fc_private.memory_documents d on d.id=s.document_id
 join fc_private.memory_chunks c on c.document_id=s.document_id and c.ordinal=s.ordinal
 join public.file_assets f on f.id=d.asset_id
 where tenant_kind='institution' and s.scope='institution' and s.account_id=tenant and s.revision=p_revision
 and d.scope='institution' and d.account_id=tenant and d.active and c.body_sha256=s.body_sha256
 and f.bucket_id='fc-institution-memory' and f.account_id=tenant and f.lifecycle='available' and (f.expires_at is null or f.expires_at>clock_timestamp())
 order by s.embedding operator(extensions.<=>) v limit p_limit
 )
 select h.document_id,h.ordinal,1-h.distance from (select * from global_hits union all select * from tenant_hits) h
 order by h.distance,h.document_id,h.ordinal limit p_limit;
end $$;
revoke all on function public.fc_semantic_index_input(uuid),public.fc_semantic_index_put(uuid,int,text,text,jsonb),public.fc_semantic_search(uuid,uuid,text,jsonb,int) from public,anon,authenticated;
grant execute on function public.fc_semantic_index_input(uuid),public.fc_semantic_index_put(uuid,int,text,text,jsonb),public.fc_semantic_search(uuid,uuid,text,jsonb,int) to service_role;
commit;
