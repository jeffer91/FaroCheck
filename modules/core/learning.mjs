import {publicTopic,cleanDoi,httpsLink,PROVIDERS} from './researcher.mjs';
// Server-only. Candidate metadata cannot authorize reuse; only approved staged assets can be indexed.
export function createLearningWorker({researcher,store,loadApprovedText,log=()=>{}}={}){
 if(typeof researcher?.discover!=="function"||!["guard","recordCandidates","listApproved","ingestApproved","complete"].every(k=>typeof store?.[k]==="function"))throw new TypeError("trusted learning dependencies required");
 function fault(code,retryable=false){return Object.assign(new Error(code),{code,retryable});}
 async function guard(context){if(await store.guard(context)!==true)throw fault("quota_exhausted",true);}
 return Object.freeze({async learnAuthorizedSources(context){
  if(!context?.jobId||!context?.leaseToken||!context?.topic||context.accountId||context.reviewId)throw fault("policy_denied");
  publicTopic(context.topic);
  await guard(context);
  const discovery=await researcher.discover({topic:context.topic,purpose:"learning",limit:10});
  if(!Array.isArray(discovery?.items)||discovery.items.length>60||!Array.isArray(discovery?.outcomes))throw fault("invalid_result");
  const metadata=discovery.items.map(r=>{
   if(!r||!Object.hasOwn(PROVIDERS,r.provider)||r.kind!=="metadata"||r.indexable!==false||r.rightsStatus!=="unverified"||typeof r.providerId!=="string"||!r.providerId||r.providerId.length>255||typeof r.title!=="string"||!r.title.trim()||r.title.length>2000||!httpsLink(r.url))throw fault("invalid_result");
   const doi=cleanDoi(r.doi);if(r.doi!=null&&!doi)throw fault("invalid_result");
   return {key:doi?"doi:"+doi:r.provider+":"+r.providerId,provider:r.provider,provider_id:r.providerId,title:r.title,url:r.url,doi};
  });
  await guard(context);
  const registered=await store.recordCandidates(context,metadata);
  if(!Number.isInteger(registered)||registered<0||registered>metadata.length)throw fault("invalid_result");
  const approvals=await store.listApproved(context,5);
  if(!Array.isArray(approvals)||approvals.length>5)throw fault("invalid_result");
  let processed=0;
  for(const a of approvals){
   await guard(context);
   if(!a?.id||!a?.asset_id)throw fault("invalid_result");
   if(typeof loadApprovedText!=="function")throw fault("dependency_unavailable",true);
   const extracted=await loadApprovedText({assetId:a.asset_id,scope:"global",jobId:context.jobId,leaseToken:context.leaseToken});
   if(extracted?.assetId!==a.asset_id||typeof extracted.text!=="string"||!extracted.text.trim()||extracted.text.length>250000)throw fault("invalid_result");
   await guard(context);
   const result=await store.ingestApproved(context,a.id,extracted.text);
   if(!result?.documentId)throw fault("invalid_result");
   processed++;
  }
  const successful=discovery.outcomes.filter(x=>x?.status==="success").length;
  if(!successful&&!processed)throw fault("dependency_unavailable",true);
  const committed=await store.complete(context,{discovered:metadata.length,registered,processed,successfulProviders:successful});
  if(committed!==true)throw fault("lease_lost",true);
  try{log({jobId:context.jobId,topic:context.topic,discovered:metadata.length,registered,processed,successfulProviders:successful});}catch{}
  return {committed:true,scope:"global",discovered:metadata.length,registered,processed};
 }});
}

export function createLearningStore(rpc){
 if(typeof rpc!=="function")throw new TypeError("trusted RPC required");
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw Object.assign(new Error("learning RPC failed"),{code:"transient_failure",retryable:true});return data;}
 const job=c=>({p_job:c.jobId,p_token:c.leaseToken});
 return Object.freeze({
  schedule:()=>call("fc_learning_schedule",{}),
  guard:c=>call("fc_learning_guard",job(c)),
  recordCandidates:(c,rows)=>call("fc_learning_candidates",{...job(c),p_rows:rows}),
  listApproved:(c,limit)=>call("fc_learning_approved",{...job(c),p_limit:limit}),
  ingestApproved:async(c,id,text)=>({documentId:await call("fc_learning_ingest",{...job(c),p_candidate:id,p_text:text})}),
  complete:(c,x)=>call("fc_learning_complete",{...job(c),p_discovered:x.discovered,p_registered:x.registered,p_processed:x.processed,p_providers:x.successfulProviders})
 });
}
