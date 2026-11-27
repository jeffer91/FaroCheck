// Server-only adapter contract. No external provider enabled by default; no private text goes to external services.
export function createTranslator({catalogLookup,providers=[],authorizeQuota=async()=>false}={}){
 const adapters=[...providers];
 return async function translateText({text,source,target,scope="private",allowExternal=false}){
  if(typeof text!=="string"||!text.trim()||text.length>20000)throw new TypeError("invalid text");
  if(!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(source)||!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(target))throw new TypeError("invalid language");
  if(!["public","private"].includes(scope))throw new TypeError("invalid scope");
  if(source===target)return {text,source,target,provider:"identity",original:text};
  if(scope==="public"&&catalogLookup){const found=await catalogLookup({text,source,target});if(typeof found==="string"&&found.trim())return {text:found,source,target,provider:"catalog",original:text};}
  for(const p of adapters){
   if(!p||p.enabled!==true||p.cost!=="free"||typeof p.translate!=="function"||typeof p.id!=="string")continue;
   if(p.local!==true){if(!allowExternal||scope!=="public"||!(await authorizeQuota({provider:p.id,characters:text.length})))continue;}
   try{const result=await p.translate({text,source,target});if(typeof result==="string"&&result.trim())return {text:result,source,target,provider:p.id,original:text};}catch{}
  }
  throw new Error("translation unavailable");
 };
}
