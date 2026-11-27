-- Block 07: run on dedicated FaroCheck project after migration 005.
select count(*)=2 and bool_and(relrowsecurity) as memory_rls from pg_class where oid in ('fc_private.memory_documents'::regclass,'fc_private.memory_chunks'::regclass);
select not has_table_privilege('authenticated','fc_private.memory_chunks','SELECT') and not has_table_privilege('anon','fc_private.memory_documents','SELECT') and not has_table_privilege('service_role','fc_private.memory_chunks','INSERT') as no_direct_access;
select not has_function_privilege('authenticated','public.fc_memory_search(uuid,uuid,text,int,text,text)','EXECUTE') and not has_function_privilege('anon','public.fc_memory_ingest(uuid,text,uuid,text,text,text,text[],text)','EXECUTE') as privileged_only;
select count(*)=5 as expected_indices from pg_indexes where schemaname='fc_private' and indexname in ('fc_mem_global_hash','fc_mem_institution_hash','fc_mem_scope_lang','fc_mem_topics','fc_mem_chunk_fts');
-- Functional and EXPLAIN ANALYZE tests with synthetic source assets: see docs/BLOQUE-07.md.
