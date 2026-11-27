// Server-only. Fixed public taxonomy; never pass extracted customer text to external providers.
const TOPICS={
  "education": "education learning teaching",
  "health": "medicine public health",
  "engineering": "engineering technology",
  "computing": "computer science algorithms",
  "business": "business management finance",
  "social_sciences": "social sciences society",
  "law": "law legal studies",
  "natural_sciences": "biology chemistry physics",
  "environment": "environment sustainability",
  "humanities": "humanities history literature"
};
export const PROVIDERS=Object.freeze({
  "crossref": {
    "label": "Crossref",
    "documentation": "https://www.crossref.org/documentation/retrieve-metadata/rest-api/",
    "kind": "metadata",
    "dailyCap": 100,
    "intervalSeconds": 5,
    "requiresKey": false
  },
  "openalex": {
    "label": "OpenAlex",
    "documentation": "https://help.openalex.org/api/",
    "kind": "metadata",
    "dailyCap": 100,
    "intervalSeconds": 5,
    "requiresKey": true
  },
  "europepmc": {
    "label": "Europe PMC",
    "documentation": "https://europepmc.org/RestfulWebService",
    "kind": "metadata",
    "dailyCap": 100,
    "intervalSeconds": 5,
    "requiresKey": false
  }
});
export function publicTopic(topic){if(typeof topic!=="string"||!Object.hasOwn(TOPICS,topic))throw new TypeError("public taxonomy topic required");return TOPICS[topic];}

export function cleanDoi(value){if(typeof value!=="string")return null;const d=value.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,"").toLowerCase();return /^10\.\d{4,9}\/[^\s<>?#]+$/.test(d)&&d.length<=255?d:null;}

export function httpsLink(v){if(typeof v!=="string"||v.length>2048||!/^https:\/\/[a-z0-9.-]+(?::443)?(?:[/?#]|$)/i.test(v))return null;return v;}

export function normalizeRecord(provider,item){
 if(!item||typeof item!=="object")return null;
 let id,title,doi,url,year,licenseHints=[];
 if(provider==="crossref"){doi=cleanDoi(item.DOI);id=doi;title=item.title?.[0];url=doi?"https://doi.org/"+doi:null;year=item.published?.["date-parts"]?.[0]?.[0];licenseHints=Array.isArray(item.license)?item.license.map(l=>httpsLink(l.URL)).filter(Boolean):[];}
 else if(provider==="openalex"){id=typeof item.id==="string"&&/^https:\/\/openalex\.org\/W\d+$/.test(item.id)?item.id:null;doi=cleanDoi(item.doi);title=item.title;url=doi?"https://doi.org/"+doi:id;year=item.publication_year;const l=item.best_oa_location?.license;if(typeof l==="string"&&l.length<80)licenseHints=[l];}
 else if(provider==="europepmc"){id=typeof item.id==="string"&&/^[a-zA-Z0-9.-]{1,80}$/.test(item.id)&&typeof item.source==="string"&&/^[A-Z]{2,12}$/.test(item.source)?item.source+":"+item.id:null;doi=cleanDoi(item.doi);title=item.title;url=doi?"https://doi.org/"+doi:id?"https://europepmc.org/article/"+id.replace(":","/"):null;year=Number(item.pubYear);}
 else return null;
 if(!id||typeof title!=="string"||!title.trim()||title.length>2000||!httpsLink(url))return null;
 return {provider,providerId:id,title:title.trim(),doi,url,year:Number.isInteger(year)&&year>=1000&&year<=2100?year:null,licenseHints:[...new Set(licenseHints)].slice(0,10),kind:"metadata",rightsStatus:"unverified",indexable:false};
}

export function mergeRecords(rows,limit=60){
 const found=new Map();
 for(const row of rows){if(!row)continue;const key=row.doi?"doi:"+row.doi:row.provider+":"+row.providerId;const prior=found.get(key);if(prior){if(!prior.discoveredBy.includes(row.provider))prior.discoveredBy.push(row.provider);}else found.set(key,{...row,discoveredBy:[row.provider]});}
 return [...found.values()].slice(0,limit);
}

export function createResearcher({adapters,quota,log=()=>{}}={}){
 if(typeof quota?.reserve!=="function"||typeof quota?.record!=="function")throw new TypeError("durable quota required");
 const available=Object.entries(adapters||{}).filter(([id,a])=>Object.hasOwn(PROVIDERS,id)&&typeof a?.search==="function");
 return Object.freeze({async discover({topic,purpose="learning",limit=10}={}){
  const query=publicTopic(topic);if(!["learning","review"].includes(purpose)||!Number.isInteger(limit)||limit<1||limit>20)throw new TypeError("invalid discovery");
  const rows=[],outcomes=[];
  for(const [id,adapter] of available){
   const reservation=await quota.reserve(id,purpose);
   if(!reservation?.allowed){outcomes.push({provider:id,status:"blocked"});continue;}
   if(typeof reservation.token!=="string"||!reservation.token)throw new Error("invalid quota reservation");
   let status="success",count=0,retryAfterSeconds=0;
   try{
    const result=await adapter.search(query,limit);
    if(!Array.isArray(result)||result.length>limit)throw Error("invalid response");
    const normalized=result.map(x=>normalizeRecord(id,x)).filter(Boolean);rows.push(...normalized);count=normalized.length;
   }catch(e){status=e?.status===429?"rate_limited":"failed";retryAfterSeconds=Number.isInteger(e?.retryAfterSeconds)?Math.min(86400,Math.max(0,e.retryAfterSeconds)):0;}
   await quota.record(reservation.token,status,count,retryAfterSeconds);
   const event={provider:id,status,count};outcomes.push(event);try{log(event)}catch{}
  }
  return {items:mergeRecords(rows),outcomes,coverage:"metadata-discovery-only",indexable:false};
 }});
}

export function createQuotaAdapter(rpc){
 if(typeof rpc!=="function")throw new TypeError("trusted RPC required");
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw Error("quota RPC failed");return data;}
 return Object.freeze({reserve:async(id,purpose)=>{const data=await call("fc_provider_reserve",{p_provider:id,p_purpose:purpose});const row=Array.isArray(data)?data[0]:data;return {allowed:row?.allowed===true,token:row?.token??null};},record:(token,status,count,retryAfterSeconds=0)=>call("fc_provider_record",{p_token:token,p_status:status,p_count:count,p_retry_after:retryAfterSeconds})});
}
