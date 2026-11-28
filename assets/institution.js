// Public contract and RPC client. Server is authoritative.
export function institutionTerm(months){if(![6,12].includes(months))throw TypeError("invalid term");return months;}

export function institutionBalance(grants,at){
 const now=Date.parse(at);if(!Number.isFinite(now)||!Array.isArray(grants))throw TypeError("invalid input");
 const seen=new Set();let allocated=0,used=0,reserved=0;
 for(const g of grants){if(typeof g.id!=="string"||!g.id||seen.has(g.id)||![g.quantity,g.used,g.reserved].every(Number.isSafeInteger)||g.quantity<1||g.used<0||g.reserved<0||g.used+g.reserved>g.quantity||!Number.isFinite(Date.parse(g.startsAt))||!Number.isFinite(Date.parse(g.endsAt))||Date.parse(g.startsAt)>=Date.parse(g.endsAt)||typeof g.authorized!=="boolean")throw TypeError("invalid grant");seen.add(g.id);if(!g.authorized||Date.parse(g.startsAt)>now||Date.parse(g.endsAt)<=now)continue;allocated+=g.quantity;used+=g.used;reserved+=g.reserved;if(![allocated,used,reserved].every(Number.isSafeInteger))throw Error("overflow");}
 return {allocated,used,reserved,available:allocated-used-reserved};
}

export function validInviteCode(code){return typeof code==="string"&&/^[a-f0-9]{64}$/i.test(code.trim());}

export function normalizeInstitution(data){
 if(data===null)return null;
 if(!data||!["admin","reviewer"].includes(data.role)||typeof data.name!=="string"||!Array.isArray(data.licenses)||data.licenses.length>20||!Array.isArray(data.usage)||data.usage.length>101)throw TypeError("invalid institution");
 for(const l of data.licenses){institutionTerm(l.term_months);if(!["active","scheduled","expired","revoked"].includes(l.status)||!Number.isFinite(Date.parse(l.starts_at))||!Number.isFinite(Date.parse(l.ends_at)))throw TypeError("invalid license");}
 for(const u of data.usage){if(typeof u.user_id!=="string"||!["admin","reviewer","former"].includes(u.role)||![u.completed,u.reserved,u.failed].every(x=>Number.isSafeInteger(x)&&x>=0)||typeof u.name!=="string")throw TypeError("invalid usage");}
 if(data.role!=="admin"&&data.usage.length)throw TypeError("private usage");
 return data;
}

export function createInstitutionService(rpc){
 if(typeof rpc!=="function")throw TypeError("RPC required");
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw Error("institution service unavailable");return data;}
 return Object.freeze({overview:async account=>normalizeInstitution(await call("fc_institution_overview",{p_account:account})),invite:(account,email,role="reviewer")=>call("fc_institution_invite",{p_account:account,p_email:email,p_role:role}),accept:code=>{if(!validInviteCode(code))throw TypeError("invalid invitation");return call("fc_institution_accept",{p_code:code.trim().toLowerCase()});},remove:(account,user)=>call("fc_institution_remove",{p_account:account,p_user:user})});
}
