// Server-only payment boundary. No adapter enabled by default; no fake capture or client credit issuance.
export function validateVerifiedPayment(order,payment){
 const ref=x=>typeof x==="string"&&x.length>=1&&x.length<=255&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
 if(!order||!payment||payment.verified!==true||payment.status!=="captured"||payment.orderId!==order.id||payment.provider!==order.provider||payment.merchantRef!==order.merchantRef||!ref(payment.paymentRef)||!ref(payment.eventRef)||payment.currency!=="USD"||order.currency!=="USD"||!Number.isSafeInteger(order.amountMinor)||order.amountMinor<=0||payment.amountMinor!==order.amountMinor||!Number.isFinite(Date.parse(payment.paidAt)))throw Error("payment mismatch");
 if(order.kind==="monthly"){
  if(!ref(payment.subscriptionRef)||!Number.isFinite(Date.parse(payment.periodStart))||!Number.isFinite(Date.parse(payment.periodEnd))||Date.parse(payment.periodEnd)-Date.parse(payment.periodStart)<27*86400000||Date.parse(payment.periodEnd)-Date.parse(payment.periodStart)>32*86400000||order.subscriptionRef&&payment.subscriptionRef!==order.subscriptionRef)throw Error("invalid billing cycle");
 }else if(payment.subscriptionRef!=null||payment.periodStart!=null||payment.periodEnd!=null)throw Error("unexpected subscription");
 return {orderId:order.id,provider:order.provider,eventRef:payment.eventRef,paymentRef:payment.paymentRef,amountMinor:payment.amountMinor,currency:"USD",paidAt:payment.paidAt,merchantRef:payment.merchantRef,subscriptionRef:payment.subscriptionRef??null,periodStart:payment.periodStart??null,periodEnd:payment.periodEnd??null};
}

export function createPaymentProcessor({providers,store,log=()=>{}}={}){
 if(!providers||!["findOrder","settle","recordRefund"].every(k=>typeof store?.[k]==="function"))throw TypeError("trusted dependencies required");
 function adapter(id){if(typeof id!=="string"||!Object.hasOwn(providers,id)||providers[id].enabled!==true||typeof providers[id].verifyEvent!=="function"||typeof providers[id].readTransaction!=="function")throw Error("provider unavailable");return providers[id];}
 return Object.freeze({async handleEvent(provider,rawBody,headers){
  const a=adapter(provider);
  if(!(rawBody instanceof Uint8Array)||rawBody.length<1||rawBody.length>262144)throw Error("invalid webhook");
  // Signature/authenticity verification uses ORIGINAL bytes, then independent provider readback.
  const e=await a.verifyEvent(rawBody,headers);
  if(e?.verified!==true||typeof e.eventRef!=="string"||!e.eventRef||e.eventRef.length>255||typeof e.transactionRef!=="string"||!e.transactionRef||e.transactionRef.length>255||!["capture","refund"].includes(e.kind))throw Error("unverified event");
  const p=await a.readTransaction(e);
  if(p?.verified!==true||p.provider!==provider||p.eventRef!==e.eventRef||typeof p.orderId!=="string"||!p.orderId)throw Error("unverified transaction");
  const order=await store.findOrder(p.orderId);if(!order||order.provider!==provider||order.merchantRef!==p.merchantRef)throw Error("unknown order");
  let result;
  if(e.kind==="capture")result=await store.settle(validateVerifiedPayment(order,p));
  else{
   if(p.status!=="refunded"||p.currency!=="USD"||!Number.isSafeInteger(p.amountMinor)||p.amountMinor<1||p.amountMinor>order.amountMinor||typeof p.refundRef!=="string"||!p.refundRef||p.refundRef.length>255||typeof p.paymentRef!=="string"||!p.paymentRef||p.paymentRef.length>255)throw Error("refund mismatch");
   result=await store.recordRefund({orderId:order.id,provider,eventRef:e.eventRef,paymentRef:p.paymentRef,refundRef:p.refundRef,amountMinor:p.amountMinor,currency:p.currency});
  }
  if(!result||!["settled","duplicate","refund-recorded"].includes(result.status))throw Error("settlement not committed");
  try{log({provider,orderId:order.id,status:result.status});}catch{}
  return result;
 }});
}

export function createPaymentStore(rpc){
 if(typeof rpc!=="function")throw TypeError("trusted RPC required");
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw Error("payment store unavailable");return data;}
 return Object.freeze({findOrder:id=>call("fc_payment_order",{p_order:id}),settle:p=>call("fc_settle_payment",{p_payment:p}),recordRefund:p=>call("fc_record_refund",{p_refund:p})});
}
