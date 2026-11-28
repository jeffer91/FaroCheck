select extname from pg_extension where extname='vector';
select count(*)=2 and bool_and(relrowsecurity) as private_vectors from pg_class where oid in ('fc_private.semantic_models'::regclass,'fc_private.semantic_vectors'::regclass);
select count(*)=0 as no_enabled_models_initially from fc_private.semantic_models where enabled;
select not has_function_privilege('authenticated','public.fc_semantic_search(uuid,uuid,text,jsonb,int)','EXECUTE') and not has_function_privilege('anon','public.fc_semantic_index_input(uuid)','EXECUTE') as client_denied;
-- Test revision mismatch, stale hashes, revoked source, cross-tenant retrieval, cosine ranking and index recall.
