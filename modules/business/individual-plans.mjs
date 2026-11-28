// Plan contracts and deterministic balance simulation. Server database remains authoritative.
export const POLICY=Object.freeze({"freeReviews":2,"timeZone":"America/Guayaquil","rollover":false,"currency":"USD","creditCost":1});
export function monthlyFreePeriod(instant){
 const date=new Date(instant);
 if(!Number.isFinite(date.getTime()))throw TypeError("invalid date");
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:POLICY.timeZone,year:"numeric",month:"2-digit"}).formatToParts(date),year=Number(parts.find(x=>x.type==="year").value),month=Number(parts.find(x=>x.type==="month").value);
 return {periodKey:String(year).padStart(4,"0")+"-"+String(month).padStart(2,"0"),quantity:2,timeZone:POLICY.timeZone,rollover:false};
}

export function validateOffer(offer){
 if(!offer||typeof offer.code!=="string"||!/^[a-z][a-z0-9_-]{1,49}$/.test(offer.code)||!["purchase","monthly"].includes(offer.kind)||!Number.isInteger(offer.version)||offer.version<1||!Number.isInteger(offer.quantity)||offer.quantity<1||offer.quantity>100000||!Number.isSafeInteger(offer.priceMinor)||offer.priceMinor<1||offer.priceMinor>100000000||offer.currency!=="USD"||typeof offer.termsRef!=="string"||!offer.termsRef.trim()||offer.termsRef.length>300)throw TypeError("invalid approved offer");
 if(offer.kind==="purchase"&&offer.validityDays!==null&&(!Number.isInteger(offer.validityDays)||offer.validityDays<1||offer.validityDays>3650))throw TypeError("invalid package validity");
 if(offer.kind==="monthly"&&offer.validityDays!==null)throw TypeError("monthly uses verified billing cycle");
 return {...offer};
}

export function grantBalance(grants,reviews,at){
 const now=Date.parse(at);if(!Number.isFinite(now)||!Array.isArray(grants)||!Array.isArray(reviews))throw TypeError("invalid balance input");
 const ids=new Set(),reviewIds=new Set(),rows=[];
 for(const g of grants){
  if(typeof g.id!=="string"||!g.id||ids.has(g.id)||!["free","purchase","monthly"].includes(g.kind)||!Number.isInteger(g.quantity)||g.quantity<1||!Number.isFinite(Date.parse(g.startsAt))||g.endsAt!==null&&(!Number.isFinite(Date.parse(g.endsAt))||Date.parse(g.endsAt)<=Date.parse(g.startsAt)))throw TypeError("invalid grant");
  ids.add(g.id);
 }
 for(const r of reviews){if(typeof r.id!=="string"||!r.id||reviewIds.has(r.id)||!ids.has(r.grantId)||!["reserved","completed","failed"].includes(r.status)||!Number.isFinite(Date.parse(r.createdAt)))throw TypeError("invalid review");reviewIds.add(r.id);}
 for(const g of grants){if(Date.parse(g.startsAt)>now||(g.endsAt!==null&&Date.parse(g.endsAt)<=now))continue;
  const relevant=reviews.filter(r=>r.grantId===g.id),used=relevant.filter(r=>r.status==="completed").length,reserved=relevant.filter(r=>r.status==="reserved"&&Date.parse(r.createdAt)>now-1800000).length;
  if(used+reserved>g.quantity)throw Error("credit invariant violation");
  rows.push({id:g.id,kind:g.kind,allocated:g.quantity,used,reserved,available:g.quantity-used-reserved,endsAt:g.endsAt});
 }
 rows.sort((a,b)=>(a.endsAt===null?Infinity:Date.parse(a.endsAt))-(b.endsAt===null?Infinity:Date.parse(b.endsAt))||(a.id<b.id?-1:1));
 return {grants:rows,allocated:rows.reduce((s,r)=>s+r.allocated,0),used:rows.reduce((s,r)=>s+r.used,0),reserved:rows.reduce((s,r)=>s+r.reserved,0),available:rows.reduce((s,r)=>s+r.available,0)};
}

export function createPlanService(rpc){
 if(typeof rpc!=="function")throw TypeError("RPC required");
 async function call(name,args={}){const {data,error}=await rpc(name,args);if(error)throw Error("plan service unavailable");return data;}
 return Object.freeze({catalog:()=>call("fc_individual_catalog"),myCredits:()=>call("fc_my_individual_credits"),mySubscriptions:()=>call("fc_my_subscriptions")});
}
