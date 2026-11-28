// Trusted server only. Storage staging and render subprocess are separate deployment dependencies.
export function createReportRpc(rpc,{getMetadata}={}){
 if(typeof rpc!=='function'||typeof getMetadata!=='function')throw new TypeError('trusted dependencies required');
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw Object.assign(Error('report RPC failed'),{code:'transient_failure',retryable:true});return data;}
 const params=c=>({p_job:c.jobId,p_token:c.leaseToken});
 return {prepare:async c=>{const r=await call('fc_prepare_report',params(c));if(r?.completed||!r?.release)return r;const meta=await getMetadata(c);return {...r,title:meta.title,language:meta.language}},commit:(c,report,staged)=>call('fc_publish_report',{...params(c),p_report:report,p_pdf:staged.pdfAsset,p_xlsx:staged.xlsxAsset})};
}
