'use strict';
function projectConfig(config){
 if(config?.enabled!==true)return null;
 try{const u=new URL(config.projectUrl);
 if(u.protocol!=="https:"||u.username||u.password||u.port||u.pathname!=="/"||u.search||u.hash||! /^[a-z0-9-]+\.supabase\.co$/.test(u.hostname)||typeof config.publicKey!=="string"||config.publicKey.length<20||config.publicKey.length>5000||config.publicKey.startsWith("sb_secret_"))return null;
 // JWT legacy anon key only; never permit a service role JWT in the distributed binary.
 if(!config.publicKey.startsWith("sb_publishable_")){const parts=config.publicKey.split(".");if(parts.length!==3||JSON.parse(Buffer.from(parts[1],"base64url").toString("utf8")).role!=="anon")return null;}
 return {origin:u.origin,publicKey:config.publicKey,downloads:config.downloads===true};
 }catch{return null;}
}

function isUuid(s){return typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);}

function safeReportUrl(s,origin){
 try{const u=new URL(s);return u.protocol==="https:"&&u.origin===origin&&!u.username&&!u.password&&u.pathname.startsWith("/storage/v1/object/sign/fc-review-reports/")&&u.searchParams.has("token")?u.href:null;}catch{return null;}
}

function fileKind(name,size){if(typeof name!=="string"||!Number.isSafeInteger(size)||size<1||size>20*1024*1024)return null;const ext=name.toLowerCase().match(/\.(pdf|docx|txt)$/)?.[1];return ext??null;}

function normalizeBalance(rows){
 if(!Array.isArray(rows)||rows.length>500)throw Error("invalid accounts");
 const seen=new Set();return rows.map(r=>{if(!isUuid(r?.account_id)||seen.has(r.account_id)||typeof r.name!=="string"||r.name.length>500)throw Error("invalid account");seen.add(r.account_id);const vals=[r.allocated,r.used,r.available].map(Number);if(!vals.every(x=>Number.isSafeInteger(x)&&x>=0)||vals[1]+vals[2]>vals[0])throw Error("invalid balance");return {id:r.account_id,name:r.name,allocated:vals[0],used:vals[1],available:vals[2],reserved:vals[0]-vals[1]-vals[2]};});
}

function normalizeHistory(rows){
 if(!Array.isArray(rows)||rows.length>21)throw Error("invalid history");const seen=new Set();
 return rows.map(r=>{if(!isUuid(r?.id)||seen.has(r.id)||!["reserved","completed","failed","expired"].includes(r.status)||!Number.isFinite(Date.parse(r.created_at)))throw Error("invalid review");seen.add(r.id);for(const v of [r.similarity_percent,r.ai_percent])if(v!==null&&(!Number.isFinite(v)||v<0||v>100||r.status!=="completed"))throw Error("invalid score");if(typeof r.pdf_available!=="boolean"||typeof r.xlsx_available!=="boolean"||r.status!=="completed"&&(r.pdf_available||r.xlsx_available))throw Error("invalid report");return {id:r.id,status:r.status,date:r.created_at,similarity:r.similarity_percent,ai:r.ai_percent,pdf:r.pdf_available,xlsx:r.xlsx_available};});
}
module.exports={projectConfig,isUuid,safeReportUrl,fileKind,normalizeBalance,normalizeHistory};
