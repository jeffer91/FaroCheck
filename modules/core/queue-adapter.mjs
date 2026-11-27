// Trusted server RPC client only; never import into Web or Desktop.
export function createQueueAdapter(rpc){
 if(typeof rpc!=="function")throw new TypeError("trusted RPC required");
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw new Error("queue RPC failed");return data;}
 return Object.freeze({
  enqueueReview:(reviewId)=>call("fc_enqueue_review",{p_review:reviewId}),
  enqueueLearning:(topic,requestId)=>call("fc_enqueue_learning",{p_topic:topic,p_request:requestId}),
  claim:async()=>{const data=await call("fc_claim_job",{});return Array.isArray(data)?data[0]??null:data??null;},
  settle:(id,token,outcome)=>call("fc_settle_job",{p_job:id,p_token:token,p_success:outcome.success,p_retryable:outcome.retryable,p_code:outcome.code})
 });
}
