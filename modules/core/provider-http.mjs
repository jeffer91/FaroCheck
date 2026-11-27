import {PROVIDERS,publicTopic} from './researcher.mjs';
// Use fixed HTTPS endpoints, no arbitrary URLs or redirects. Fetch is injectable for tests.
export function createHttpProviders({fetchImpl=globalThis.fetch,openAlexKey='',contactEmail='',enabled=[]}={}){
 if(typeof fetchImpl!=='function')throw new TypeError('fetch required');
 const result={};
 async function request(url){
  const response=await fetchImpl(url,{method:'GET',redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000)});
  if(!response.ok){const e=new Error('provider request failed');e.status=response.status;const raw=response.headers.get('retry-after');const seconds=raw&&/^\d+$/.test(raw)?Number(raw):raw?Math.ceil((Date.parse(raw)-Date.now())/1000):0;e.retryAfterSeconds=Number.isFinite(seconds)?Math.max(0,Math.min(86400,seconds)):0;throw e;}
  // Bound decoded response size, including responses without Content-Length.
  const reader=response.body?.getReader();if(!reader)throw Error('missing response');
  let bytes=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2000000){await reader.cancel();throw Error('response too large')}chunks.push(value)}}finally{reader.releaseLock()}
  const buffer=new Uint8Array(bytes);let offset=0;for(const c of chunks){buffer.set(c,offset);offset+=c.byteLength}return JSON.parse(new TextDecoder().decode(buffer));
 }
 for(const id of enabled){
  if(!Object.hasOwn(PROVIDERS,id))throw Error('unknown provider');
  if(id==='openalex'&&!openAlexKey)continue;
  result[id]={async search(query,limit){
   // Accept only exact predefined public query strings; not arbitrary text even in direct adapter use.
   if(!['education','health','engineering','computing','business','social_sciences','law','natural_sciences','environment','humanities'].some(t=>publicTopic(t)===query)||!Number.isInteger(limit)||limit<1||limit>20)throw Error('invalid public query');
   let url,extract;
   if(id==='crossref'){url=new URL('https://api.crossref.org/works');url.searchParams.set('query',query);url.searchParams.set('rows',String(limit));url.searchParams.set('select','DOI,title,published,license');if(contactEmail)url.searchParams.set('mailto',contactEmail);extract=j=>j.message?.items;}
   if(id==='openalex'){url=new URL('https://api.openalex.org/works');url.searchParams.set('search',query);url.searchParams.set('per_page',String(limit));url.searchParams.set('select','id,doi,title,publication_year,best_oa_location');url.searchParams.set('api_key',openAlexKey);extract=j=>j.results;}
   if(id==='europepmc'){url=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');url.searchParams.set('query',query);url.searchParams.set('format','json');url.searchParams.set('pageSize',String(limit));extract=j=>j.resultList?.result;}
   const rows=extract(await request(url));if(!Array.isArray(rows))throw Error('invalid metadata');return rows.slice(0,limit);
  }};
 }
 return Object.freeze(result);
}
