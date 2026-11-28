// Private business client, no privileged key or payment operations.
export function financialTotals(captured,refunded){
 if(![captured,refunded].every(v=>Number.isSafeInteger(v)&&v>=0))throw TypeError("invalid amounts");
 return {captured_minor:captured,refunded_minor:refunded,net_minor:captured-refunded,profit_minor:null};
}

export function validateOfferDraft(d){
 if(!d||!["personal","institution"].includes(d.scope)||typeof d.code!=="string"||!/^[a-z][a-z0-9_-]{1,49}$/.test(d.code)||!Number.isSafeInteger(d.quantity)||d.quantity<1||d.quantity>(d.scope==="personal"?100000:1000000)||!Number.isSafeInteger(d.price_minor)||d.price_minor<1||d.price_minor>(d.scope==="personal"?100000000:1000000000)||typeof d.terms_ref!=="string"||!d.terms_ref.trim()||d.terms_ref.trim().length>300)throw TypeError("invalid draft");
 const personal=d.scope==="personal",kind=d.kind,term=d.term_months??null,validity=d.validity_days??null;
 if(personal?(!["purchase","monthly"].includes(kind)||term!==null||(kind==="monthly"?validity!==null:validity!==null&&(!Number.isInteger(validity)||validity<1||validity>3650))):(!["license","topup"].includes(kind)||validity!==null||(kind==="license"?![6,12].includes(term):term!==null)))throw TypeError("invalid draft terms");
 return {scope:d.scope,code:d.code,kind,quantity:d.quantity,price_minor:d.price_minor,terms_ref:d.terms_ref.trim(),term_months:term,validity_days:validity};
}

export function validateBusinessSnapshot(s){
 const count=x=>Number.isSafeInteger(x)&&x>=0;
 if(!s||!Number.isFinite(Date.parse(s.as_of))||![7,30,90].includes(s.days)||s.currency!=="USD")throw TypeError("invalid snapshot");
 for(const k of ["personal","institution","verified_users","active_users","active_institutions","new_personal","new_institution","paying_personal","free_review_users","converted_personal"])if(!count(s.customers?.[k]))throw TypeError("invalid customers");
 for(const k of ["completed","failed","reserved","free_completed","paid_completed"])if(!count(s.reviews?.[k]))throw TypeError("invalid reviews");
 if(s.reviews.free_completed+s.reviews.paid_completed!==s.reviews.completed)throw TypeError("review totals mismatch");
 if(!s.finance||s.finance.costs_minor!==null||s.finance.profit_minor!==null||!count(s.finance.captures)||!count(s.finance.refunds))throw TypeError("invalid finance");
 const totals=financialTotals(s.finance.captured_minor,s.finance.refunded_minor);
 if(totals.net_minor!==s.finance.net_minor)throw TypeError("net mismatch");
 if(!Array.isArray(s.products)||s.products.length!==4||new Set(s.products.map(x=>x.kind)).size!==4||s.products.some(x=>!["purchase","monthly","license","topup"].includes(x.kind)||!count(x.captured_minor)||!count(x.captures)))throw TypeError("invalid products");
 if(s.products.reduce((a,x)=>a+x.captured_minor,0)!==totals.captured_minor||s.products.reduce((a,x)=>a+x.captures,0)!==s.finance.captures)throw TypeError("product totals mismatch");
 for(const k of ["subscriptions","licenses","billing","orders"])if(!Array.isArray(s[k])||s[k].length>10||s[k].some(x=>typeof x.status!=="string"||!count(x.count)))throw TypeError("invalid status totals");
 if(!Array.isArray(s.expiring)||s.expiring.length>50||s.expiring.some(x=>typeof x.name!=="string"||!Number.isFinite(Date.parse(x.ends_at))||![6,12].includes(x.term_months)))throw TypeError("invalid expiries");
 if(!Array.isArray(s.offers)||s.offers.length>100||s.offers.some(x=>typeof x.id!=="string"||!Number.isInteger(x.version)||x.version<1||typeof x.enabled!=="boolean"))throw TypeError("invalid offers");
 if(!Array.isArray(s.series)||s.series.length!==s.days||s.series.some(x=>! /^\d{4}-\d{2}-\d{2}$/.test(x.day)||!count(x.captured_minor)||!count(x.refunded_minor)))throw TypeError("invalid daily series");
 if(s.series.reduce((a,x)=>a+x.captured_minor,0)!==totals.captured_minor||s.series.reduce((a,x)=>a+x.refunded_minor,0)!==totals.refunded_minor)throw TypeError("series totals mismatch");
 return s;
}

export function createBusinessService(rpc){
 if(typeof rpc!=="function")throw TypeError("authenticated RPC required");
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw Error("business_access_or_connection_failed");return data;}
 return Object.freeze({snapshot:async(days=30)=>{if(![7,30,90].includes(days))throw TypeError("invalid period");return validateBusinessSnapshot(await call("fc_business_snapshot",{p_days:days}));},draft:d=>call("fc_business_offer_draft",{p_draft:validateOfferDraft(d)}),pauseOffer:(scope,id)=>{if(!["personal","institution"].includes(scope)||typeof id!=="string"||!/^[0-9a-f-]{36}$/i.test(id))throw TypeError("invalid offer");return call("fc_business_pause_offer",{p_scope:scope,p_offer:id});}});
}
