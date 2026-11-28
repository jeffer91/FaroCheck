// Server-only orchestration. Adapters must be trusted, validate evidence and fence/idempotently commit side effects.
export function createCoordinator({queue,adapters,log=()=>{}}){
 if(!queue||!["claim","settle"].every(k=>typeof queue[k]==="function"))throw new TypeError("queue required");
 const emit=event=>{try{log(event)}catch{}};
 const allowedCodes=new Set(["dependency_unavailable","quota_exhausted","transient_failure","invalid_input","policy_denied","invalid_result","lease_lost","internal_error"]);
 function fault(code,retryable=false){return Object.assign(new Error(code),{code,retryable});}
 async function run(kind,job){
  const context=Object.freeze({jobId:job.id,leaseToken:job.lease_token,reviewId:job.review_id??null,topic:job.topic??null,accountId:job.account_id??null,attempt:job.attempts});
  if(kind==="review"){
   if(!context.reviewId||!context.accountId)throw fault("invalid_input");
   for(const k of ["loadDocument","retrieveSources","similarity","aiEstimate","publishReview"])if(typeof adapters?.[k]!=="function")throw fault("dependency_unavailable",true);
   const document=await adapters.loadDocument(context);
   if(!document||typeof document.text!=="string"||!document.text.trim())throw fault("invalid_input");
   const sources=await adapters.retrieveSources(context,document);
   if(!sources||!Array.isArray(sources.items)||sources.verified!==true)throw fault("invalid_result");
   const similarity=await adapters.similarity(context,document,sources);
   const ai=await adapters.aiEstimate(context,document);
   for(const result of [similarity,ai])if(!result||result.validated!==true||typeof result.percent!=="number"||!Number.isFinite(result.percent)||result.percent<0||result.percent>100)throw fault("invalid_result");
   const publication=await adapters.publishReview(context,{similarity,ai},document);
   if(publication?.committed!==true||publication.reviewId!==context.reviewId)throw fault("invalid_result");
   return;
  }
  if(kind==="learning"){
   if(!context.topic||context.accountId||context.reviewId)throw fault("policy_denied");
   if(typeof adapters?.learnAuthorizedSources!=="function")throw fault("dependency_unavailable",true);
   const result=await adapters.learnAuthorizedSources(context);
   if(result?.committed!==true||result.scope!=="global")throw fault("invalid_result");
   return;
  }
  throw fault("invalid_input");
 }
 return Object.freeze({async runOnce(){
  const job=await queue.claim();
  if(!job)return {state:"idle"};
  if(!job.id||!job.lease_token||!Number.isInteger(job.attempts)||job.attempts<1)throw fault("invalid_input");
  emit({jobId:job.id,kind:job.kind,state:"running",attempt:job.attempts});
  let outcome;
  try{await run(job.kind,job);outcome={success:true,retryable:false,code:null};}
  catch(error){const code=allowedCodes.has(error?.code)?error.code:"internal_error";outcome={success:false,retryable:allowedCodes.has(error?.code)&&error.retryable===true,code};}
  // Settlement failure is propagated, never replaced with a claimed success. Durable queue recovers expired leases.
  const state=await queue.settle(job.id,job.lease_token,outcome);
  if(!["succeeded","queued","failed","lease_lost"].includes(state))throw fault("invalid_result");
  emit({jobId:job.id,kind:job.kind,state,code:outcome.code});
  return {jobId:job.id,state,code:outcome.code};
 }});
}
