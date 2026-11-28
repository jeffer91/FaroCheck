// Technology management. Authenticated user RPC only; no keys or customer content.
export function quotaSummary(p){
 if(!p||!["crossref","openalex","europepmc"].includes(p.provider)||typeof p.enabled!=="boolean"||typeof p.eligible!=="boolean"||!Number.isSafeInteger(p.daily_cap)||p.daily_cap<1||p.daily_cap>100||!Number.isSafeInteger(p.calls)||p.calls<0||!Number.isSafeInteger(p.failed)||p.failed<0||p.failed>p.calls)throw TypeError("invalid quota snapshot");
 return {...p,remaining:Math.max(0,p.daily_cap-p.calls),learningRemaining:Math.max(0,Math.floor(p.daily_cap*.75)-p.calls),percent:Math.min(100,Math.round(p.calls*100/p.daily_cap))};
}

export function validateSnapshot(s){
 if(!s||!Number.isFinite(Date.parse(s.as_of))||!Array.isArray(s.providers)||s.providers.length!==3||new Set(s.providers.map(p=>p.provider)).size!==3||s.budget?.initial_usd!==0||s.budget?.paid_allowed!==false||s.budget?.actual_cost_usd!==null)throw TypeError("invalid control snapshot");
 const count=v=>Number.isSafeInteger(v)&&v>=0;
 for(const k of ["global_documents","institution_documents","chunks","vectors","new_global_24h"])if(!count(s.memory?.[k]))throw TypeError("invalid memory count");
 for(const k of ["database_bytes","registered_bytes"])if(!count(s.storage?.[k]))throw TypeError("invalid storage count");
 if(!s.learning||typeof s.learning.enabled!=="boolean"||typeof s.learning.capacity_fresh!=="boolean"||!count(s.learning.jobs_24h)||!count(s.learning.indexed_24h)||!count(s.learning.daily_jobs)||!count(s.learning.storage_ceiling_bytes)||!count(s.learning.database_ceiling_bytes)||!(s.learning.measured_bytes===null||count(s.learning.measured_bytes)))throw TypeError("invalid learning state");
 if(!Array.isArray(s.jobs)||s.jobs.length>8||s.jobs.some(j=>!["review","learning"].includes(j.kind)||!["queued","running","failed","succeeded"].includes(j.status)||!count(j.count)))throw TypeError("invalid job snapshot");
 if(!Array.isArray(s.languages)||s.languages.length>4||s.languages.some(j=>!["es","en","pt","und"].includes(j.language)||!count(j.count)))throw TypeError("invalid language counts");
 if(!Array.isArray(s.topics)||s.topics.length>50||s.topics.some(j=>typeof j.topic!=="string"||!count(j.count)))throw TypeError("invalid topic counts");
 if(!Array.isArray(s.sources)||s.sources.length>30||s.sources.some(x=>typeof x.title!=="string"||!["discovered","approved","indexed","rejected","revoked"].includes(x.state)||!["crossref","openalex","europepmc"].includes(x.provider)))throw TypeError("invalid source metadata");
 if(!s.models||!count(s.models.semantic_enabled)||typeof s.models.release_enabled!=="boolean"||s.models.accuracy!==null)throw TypeError("invalid model status");
 return {...s,providers:s.providers.map(quotaSummary)};
}

export function createControlService(rpc){
 if(typeof rpc!=="function")throw TypeError("authenticated RPC required");
 async function call(name,args={}){const {data,error}=await rpc(name,args);if(error)throw Error("control_access_or_connection_failed");return data;}
 return Object.freeze({snapshot:async()=>validateSnapshot(await call("fc_control_snapshot")),pauseProvider:provider=>{if(!["crossref","openalex","europepmc"].includes(provider))throw TypeError("invalid provider");return call("fc_control_pause",{p_target:"provider",p_provider:provider});},pauseLearning:()=>call("fc_control_pause",{p_target:"learning",p_provider:null}),pausePublication:()=>call("fc_control_pause",{p_target:"publication",p_provider:null})});
}
