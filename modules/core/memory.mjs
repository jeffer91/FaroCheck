// Server-only. Input must come from authorized acquisition/extraction, never from an untrusted client.
export function normalizeText(text){
 if(typeof text!=="string")throw new TypeError("invalid text");
 const value=text.normalize("NFC").replace(/\r\n?/g,"\n").trim();
 if(!value||value.includes("\u0000")||Array.from(value).length>250000)throw new TypeError("invalid text size or content");
 return value;
}

export function normalizeTopics(topics=[]){
 if(!Array.isArray(topics)||topics.length>12||topics.some(t=>typeof t!=="string"||!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(t)))throw new TypeError("invalid topics");
 return [...new Set(topics)].sort();
}

export function prepareMemoryInput(input){
 if(!input||!["global","institution"].includes(input.scope))throw new TypeError("invalid scope");
 const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 if(!uuid(input.assetId))throw new TypeError("asset required");
 if(input.scope==="institution"?!uuid(input.actorId):input.actorId!=null)throw new TypeError("invalid actor");
 if(typeof input.authorizationRef!=="string"||!input.authorizationRef.trim()||input.authorizationRef.length>300)throw new TypeError("authorization required");
 if(typeof input.title!=="string"||!input.title.trim()||input.title.length>500)throw new TypeError("invalid title");
 const language=input.language??"und";if(!["es","en","pt","und"].includes(language))throw new TypeError("invalid language");
 return {p_asset:input.assetId,p_scope:input.scope,p_actor:input.actorId??null,p_authorization:input.authorizationRef.trim(),p_title:input.title.trim(),p_language:language,p_topics:normalizeTopics(input.topics),p_text:normalizeText(input.text)};
}

export function createMemoryAdapter(rpc){
 if(typeof rpc!=="function")throw new TypeError("trusted RPC required");
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw new Error("memory RPC failed");return data;}
 return Object.freeze({
  ingest:input=>call("fc_memory_ingest",prepareMemoryInput(input)),
  search:async(context,query,{limit=30,language=null,topic=null}={})=>{
   if(!context?.jobId||!context?.leaseToken||!context?.reviewId)throw new TypeError("review job required");
   if(typeof query!=="string"||!query.trim()||query.length>500||!Number.isInteger(limit)||limit<1||limit>100)throw new TypeError("invalid query");
   if(language!==null&&!["es","en","pt","und"].includes(language))throw new TypeError("invalid language");
   if(topic!==null&&!normalizeTopics([topic]).length)throw new TypeError("invalid topic");
   const data=await call("fc_memory_search",{p_job:context.jobId,p_token:context.leaseToken,p_query:query.trim(),p_limit:limit,p_language:language,p_topic:topic});
   if(!Array.isArray(data))throw new Error("invalid memory response");
   return data;
  },
  deactivate:(documentId)=>call("fc_memory_deactivate",{p_document:documentId})
 });
}
