// Public dashboard data validation; authorization is always server-side.
export function normalizeReviewRows(rows){
 if(!Array.isArray(rows)||rows.length>21)throw Error("invalid history response");
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const ids=new Set();
 return rows.map(r=>{if(!uuid(r?.id)||ids.has(r.id)||!["reserved","completed","failed","expired"].includes(r.status)||typeof r.created_at!=="string"||!Number.isFinite(Date.parse(r.created_at)))throw Error("invalid history row");ids.add(r.id);
 const percent=x=>x===null?null:typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=100?x:undefined;
 const similarity=percent(r.similarity_percent),ai=percent(r.ai_percent);
 if(similarity===undefined||ai===undefined||r.status!=="completed"&&(similarity!==null||ai!==null)||typeof r.pdf_available!=="boolean"||typeof r.xlsx_available!=="boolean"||r.status!=="completed"&&(r.pdf_available||r.xlsx_available))throw Error("invalid history result");
 return {id:r.id,status:r.status,created_at:r.created_at,similarity_percent:similarity,ai_percent:ai,pdf_available:r.pdf_available,xlsx_available:r.xlsx_available};});
}

export function validVerificationCode(s){return typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());}

export function pageHistory(rows,pageSize=20){if(!Number.isInteger(pageSize)||pageSize<1||pageSize>20)throw Error("page size");const safe=normalizeReviewRows(rows);return {rows:safe.slice(0,pageSize),hasNext:safe.length>pageSize};}

export function safeDownloadUrl(value,projectUrl){
 try{const u=new URL(value),p=new URL(projectUrl);return u.protocol==="https:"&&u.origin===p.origin&&!u.username&&!u.password&&u.pathname.startsWith("/storage/v1/object/sign/fc-review-reports/")&&u.searchParams.has("token")?u.href:null;}catch{return null;}
}
