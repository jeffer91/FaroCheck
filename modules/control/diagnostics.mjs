// Shared health and recovery contracts, no private data or network calls in renderer.
export const COMPONENTS=["review_worker","learning_scheduler","private_storage","payment_reconciliation","maintenance"];
export function heartbeatState(row,now,maxAgeSeconds=900){
 if(!Number.isFinite(now)||!Number.isInteger(maxAgeSeconds)||maxAgeSeconds<1)throw TypeError("invalid health interval");
 if(row===null||row===undefined)return "unknown";
 const stamp=Date.parse(row.checked_at);if(!Number.isFinite(stamp)||stamp>now+1000||!["ok","failed"].includes(row.status))throw TypeError("invalid observation");
 return now-stamp>maxAgeSeconds*1000?"stale":row.status;
}

export function recoveryDecision({status,attempts,leaseExpired,kind,reviewStatus,reservationExpired,issued}){
 if(!["queued","running","succeeded","failed"].includes(status)||!["review","learning"].includes(kind)||!Number.isInteger(attempts)||attempts<0||attempts>3)throw TypeError("invalid job");
 if(!["queued","running"].includes(status))return "unchanged";
 if(status==="running"&&!leaseExpired)return "unchanged";
 if(kind==="review"){
  if(reviewStatus==="completed")return issued===true?"reconcile":"manual_review";
  if(reviewStatus==="failed"||reservationExpired===true)return "fail";
  if(reviewStatus!=="reserved")return "manual_review";
 }
 if(attempts>=3)return "fail";
 return status==="running"?"requeue":"unchanged";
}

export function createDiagnosticService(rpc){
 if(typeof rpc!=="function")throw TypeError("authenticated RPC required");
 async function call(name,args={}){const {data,error}=await rpc(name,args);if(error)throw Error("diagnostic service unavailable");return data;}
 return Object.freeze({snapshot:()=>call("fc_diagnostic_snapshot"),acknowledge:code=>{if(typeof code!=="string"||! /^[a-z_]{1,60}$/.test(code))throw TypeError("invalid alert");return call("fc_ack_diagnostic",{p_code:code});}});
}

export function createMaintenance({rpc,log=()=>{}}={}){
 if(typeof rpc!=="function")throw TypeError("trusted service required");
 let running=false;
 async function call(name,args={}){const {data,error}=await rpc(name,args);if(error)throw Error("maintenance RPC failed");return data;}
 return Object.freeze({
 observe:(component,status)=>{if(!COMPONENTS.includes(component)||!["ok","failed"].includes(status))throw TypeError("invalid observation");return call("fc_record_health",{p_component:component,p_status:status});},
 async runOnce(){
  if(running)return {state:"busy"};
  running=true;
  try{
   const result=await call("fc_recover_jobs",{p_limit:50});
   if(!result||!["requeued","failed","reconciled","manual_review"].every(k=>Number.isInteger(result[k])&&result[k]>=0)||["requeued","failed","reconciled","manual_review"].reduce((n,k)=>n+result[k],0)>50)throw Error("invalid recovery result");
   if(await call("fc_record_health",{p_component:"maintenance",p_status:"ok"})!==true)throw Error("heartbeat not confirmed");
   if(await call("fc_refresh_diagnostics")!==true)throw Error("diagnostic refresh not confirmed");
   try{log({event:"maintenance.completed",...result});}catch{}
   return {state:"completed",...result};
  }catch{
   try{await call("fc_record_health",{p_component:"maintenance",p_status:"failed"});await call("fc_refresh_diagnostics");}catch{}
   try{log({event:"maintenance.failed"});}catch{}
   throw Error("maintenance failed; confirm durable state before retry");
  }finally{running=false;}
 }
 });
}
