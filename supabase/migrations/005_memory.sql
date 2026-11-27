-- Block 07: own memory, provenance, exact deduplication and lexical indices.
-- Apply to dedicated FaroCheck database after 001–004 only.
begin;
create table fc_private.memory_documents(
 id uuid primary key default gen_random_uuid(),
 asset_id uuid not null unique references public.file_assets(id),
 scope text not null check(scope in ('global','institution')),
 account_id uuid references public.accounts(id),
 authorized_by uuid references auth.users(id),
 authorization_ref text not null check(char_length(authorization_ref) between 1 and 300),
 title text not null check(char_length(title) between 1 and 500),
 source_url text,
 reuse_rights text,
 language text not null check(language in ('es','en','pt','und')),
 topics text[] not null default '{}',
 content_sha256 text not null check(content_sha256 ~ '^[a-f0-9]{64}$'),
 character_count int not null check(character_count between 1 and 250000),
 active boolean not null default true,
 created_at timestamptz not null default now(),
 deactivated_at timestamptz,
 check(cardinality(topics)<=12),
 check(active=(deactivated_at is null)),
 check((scope='global' and account_id is null and authorized_by is null and source_url is not null and reuse_rights is not null)
 or (scope='institution' and account_id is not null and authorized_by is not null and source_url is null and reuse_rights is null))
);
-- Never compare private hashes between institutions or with the global collection.
create unique index fc_mem_global_hash on fc_private.memory_documents(content_sha256) where scope='global' and active;
create unique index fc_mem_institution_hash on fc_private.memory_documents(account_id,content_sha256) where scope='institution' and active;
create index fc_mem_scope_lang on fc_private.memory_documents(scope,account_id,language) where active;
create index fc_mem_topics on fc_private.memory_documents using gin(topics) where active;
create table fc_private.memory_chunks(
 document_id uuid not null references fc_private.memory_documents(id) on delete cascade,
 ordinal int not null check(ordinal>=0),
 start_char int not null check(start_char>=0),
 end_char int not null check(end_char>start_char),
 body text not null check(char_length(body) between 1 and 1200),
 body_sha256 text not null check(body_sha256 ~ '^[a-f0-9]{64}$'),
 search_terms tsvector generated always as (to_tsvector('pg_catalog.simple'::regconfig,body)) stored,
 primary key(document_id,ordinal),
 check(end_char-start_char=char_length(body))
);
create index fc_mem_chunk_fts on fc_private.memory_chunks using gin(search_terms);
alter table fc_private.memory_documents enable row level security;
alter table fc_private.memory_chunks enable row level security;
revoke all on fc_private.memory_documents,fc_private.memory_chunks from public,anon,authenticated,service_role;

-- Input text is extracted by trusted code from the referenced asset.
-- Global authorization is a reference to a checked reuse-rights record, not a claim that public access implies permission.
create function public.fc_memory_ingest(p_asset uuid,p_scope text,p_actor uuid,p_authorization text,p_title text,p_language text,p_topics text[],p_text text)
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.file_assets%rowtype; doc uuid; digest text; body text; piece text; pos int; n int; existing fc_private.memory_documents%rowtype;
begin
 if p_scope is null or p_scope not in ('global','institution') or p_language is null or p_language not in ('es','en','pt','und')
 or p_title is null or char_length(btrim(p_title)) not between 1 and 500
 or p_authorization is null or char_length(btrim(p_authorization)) not between 1 and 300
 or p_topics is null or cardinality(p_topics)>12
 or exists(select 1 from unnest(p_topics) t where t is null or t !~ '^[a-z0-9][a-z0-9_-]{0,79}$')
 or p_text is null or char_length(p_text) not between 1 and 250000 or btrim(p_text)='' then raise exception 'invalid memory input';end if;
 select * into a from public.file_assets where id=p_asset for update;
 if not found or a.lifecycle<>'available' or (a.expires_at is not null and a.expires_at<=clock_timestamp()) then raise exception 'asset unavailable';end if;
 if p_scope='global' then
 if a.bucket_id<>'fc-global-sources' or a.account_id is not null or a.source_url is null or a.reuse_rights is null or p_actor is not null then raise exception 'global source not authorized';end if;
 elsif a.bucket_id<>'fc-institution-memory' or a.account_id is null or p_actor is null or not exists(
 select 1 from public.memberships m join public.accounts ac on ac.id=m.account_id join auth.users u on u.id=m.user_id
 where m.account_id=a.account_id and ac.kind='institution' and m.user_id=p_actor and m.role='admin' and u.email_confirmed_at is not null)
 then raise exception 'institution source not authorized';end if;
 body:=normalize(replace(replace(p_text,E'\r\n',E'\n'),E'\r',E'\n'),NFC);
 body:=btrim(body,E' \n\t');
 n:=char_length(body);
 if n not between 1 and 250000 then raise exception 'invalid normalized text';end if;
 digest:=encode(sha256(convert_to(body,'UTF8')),'hex');
 select * into existing from fc_private.memory_documents where asset_id=a.id;
 if found then
 if not existing.active or existing.content_sha256<>digest or existing.scope<>p_scope then raise exception 'asset already registered with different content or inactive';end if;
 return existing.id;
 end if;
 insert into fc_private.memory_documents(asset_id,scope,account_id,authorized_by,authorization_ref,title,source_url,reuse_rights,language,topics,content_sha256,character_count)
 values(a.id,p_scope,a.account_id,p_actor,btrim(p_authorization),btrim(p_title),a.source_url,a.reuse_rights,p_language,p_topics,digest,n)
 on conflict do nothing returning id into doc;
 if doc is null then
 select d.id into doc from fc_private.memory_documents d join public.file_assets f on f.id=d.asset_id
 where d.scope=p_scope and d.account_id is not distinct from a.account_id and d.content_sha256=digest and d.active
 and f.lifecycle='available' and (f.expires_at is null or f.expires_at>clock_timestamp());
 if doc is null then raise exception 'inactive duplicate requires lifecycle reconciliation';end if;
 return doc;
 end if;
 -- Character offsets are zero-based, end-exclusive in normalized Unicode code points.
 -- 1200-character windows, overlap up to 150. Later blocks add word-aware evidence alignment.
 pos:=0;
 while pos<n loop
 piece:=substr(body,pos+1,1200);
 insert into fc_private.memory_chunks(document_id,ordinal,start_char,end_char,body,body_sha256)
 values(doc,pos/1050,pos,pos+char_length(piece),piece,encode(sha256(convert_to(piece,'UTF8')),'hex'));
 exit when pos+char_length(piece)>=n;
 pos:=pos+1050;
 end loop;
 return doc;
end $$;
-- Search is bound to a current review job and its server-side account, never a caller-provided tenant.
create function public.fc_memory_search(p_job uuid,p_token uuid,p_query text,p_limit int default 30,p_language text default null,p_topic text default null)
returns table(document_id uuid,scope text,title text,source_url text,language text,topics text[],ordinal int,start_char int,end_char int,body text,rank real)
language plpgsql security definer set search_path='' as $$
declare tenant uuid; tenant_kind text; q tsquery;
begin
 if p_token is null or p_query is null or char_length(btrim(p_query)) not between 1 and 500 or p_limit is null or p_limit not between 1 and 100
 or (p_language is not null and p_language not in ('es','en','pt','und'))
 or (p_topic is not null and p_topic !~ '^[a-z0-9][a-z0-9_-]{0,79}$') then raise exception 'invalid memory query';end if;
 select j.account_id,a.kind into tenant,tenant_kind
 from fc_private.core_jobs j join public.reviews r on r.id=j.review_id and r.account_id=j.account_id
 join public.accounts a on a.id=j.account_id join public.memberships m on m.account_id=r.account_id and m.user_id=r.user_id
 where j.id=p_job and j.kind='review' and j.status='running' and j.lease_token=p_token and j.lease_until>clock_timestamp()
 and r.status='reserved' and r.created_at>clock_timestamp()-interval '30 minutes';
 if not found then raise exception 'review job not authorized' using errcode='42501';end if;
 if tenant_kind='institution' and not exists(select 1 from public.licenses l where l.account_id=tenant and l.revoked_at is null and l.starts_at<=clock_timestamp() and l.ends_at>clock_timestamp()) then raise exception 'institution license inactive' using errcode='42501';end if;
 q:=plainto_tsquery('pg_catalog.simple'::regconfig,p_query);
 if numnode(q)=0 then return;end if;
 return query
 select d.id,d.scope,d.title,d.source_url,d.language,d.topics,c.ordinal,c.start_char,c.end_char,c.body,ts_rank_cd(c.search_terms,q)
 from fc_private.memory_chunks c join fc_private.memory_documents d on d.id=c.document_id
 join public.file_assets f on f.id=d.asset_id
 where c.search_terms@@q and d.active and f.lifecycle='available' and (f.expires_at is null or f.expires_at>clock_timestamp())
 and (d.scope='global' or (tenant_kind='institution' and d.scope='institution' and d.account_id=tenant))
 and (p_language is null or d.language=p_language) and (p_topic is null or d.topics@>array[p_topic])
 order by ts_rank_cd(c.search_terms,q) desc,d.id,c.ordinal limit p_limit;
end $$;
-- Trusted lifecycle operation. Stop retrieval and erase indexed text; underlying object deletion
-- and retention workflows are separate. No public endpoint.
create function public.fc_memory_deactivate(p_document uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update fc_private.memory_documents set active=false,deactivated_at=clock_timestamp() where id=p_document and active;
 if not found then return false;end if;
 delete from fc_private.memory_chunks where document_id=p_document;
 return true;
end $$;
revoke all on function public.fc_memory_ingest(uuid,text,uuid,text,text,text,text[],text),public.fc_memory_search(uuid,uuid,text,int,text,text),public.fc_memory_deactivate(uuid) from public,anon,authenticated;
grant execute on function public.fc_memory_ingest(uuid,text,uuid,text,text,text,text[],text),public.fc_memory_search(uuid,uuid,text,int,text,text),public.fc_memory_deactivate(uuid) to service_role;
commit;
