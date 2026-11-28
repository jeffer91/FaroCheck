import {wordsWithOffsets,unionIntervals} from './similarity.mjs';
// Server-only; no external embedding calls. Model must be locally licensed and calibrated.
export const MODEL_ID='multilingual-e5-small';
export function unitVector(v){
 if(!Array.isArray(v)||v.length!==384||v.some(x=>typeof x!=="number"||!Number.isFinite(x)))throw new TypeError("invalid embedding");
 const norm=Math.hypot(...v);if(!Number.isFinite(norm)||norm<1e-9)throw new TypeError("invalid embedding norm");return v.map(x=>x/norm);
}

export function cosine(a,b){const x=unitVector(a),y=unitVector(b);return Math.max(-1,Math.min(1,x.reduce((s,v,i)=>s+v*y[i],0)));}

export function semanticWindows(document,{windowWords=40,overlapWords=10,maxWindows=256}={}){
 if(typeof document?.text!=="string"||document.text.length>500000||!Number.isInteger(windowWords)||windowWords<12||windowWords>100||!Number.isInteger(overlapWords)||overlapWords<0||overlapWords>=windowWords||!Number.isInteger(maxWindows)||maxWindows<1||maxWindows>1000)throw new TypeError("invalid semantic input");
 const w=wordsWithOffsets(document.text);if(!w.length||w.length!==document.wordCount)throw new TypeError("word count mismatch");
 const out=[];for(let i=0;i<w.length;i+=windowWords-overlapWords){if(out.length>=maxWindows)throw Object.assign(Error("semantic window limit"),{code:"quota_exhausted"});const j=Math.min(i+windowWords,w.length),start=w[i].start,end=w[j-1].end;out.push({startWord:i,endWord:j,documentStart:start,documentEnd:end,text:document.text.slice(start,end)});if(j===w.length)break;}return out;
}

export function createVectorStore(rpc,modelRevision){
 if(typeof rpc!=="function"||typeof modelRevision!=="string"||!/^[a-f0-9]{64}$/.test(modelRevision))throw new TypeError("trusted vector store configuration required");
 async function call(name,args){const {data,error}=await rpc(name,args);if(error)throw Object.assign(Error("vector store unavailable"),{code:"transient_failure",retryable:true});return data;}
 return Object.freeze({
  revision:modelRevision,
  search:async(c,v,limit=5)=>{if(!c?.jobId||!c?.leaseToken||!c?.reviewId||!c?.accountId||!Number.isInteger(limit)||limit<1||limit>20)throw Object.assign(Error("invalid review context"),{code:"policy_denied"});const data=await call("fc_semantic_search",{p_job:c.jobId,p_token:c.leaseToken,p_revision:modelRevision,p_vector:unitVector(v),p_limit:limit});if(!Array.isArray(data)||data.length>limit)throw Error("invalid vector response");return data;},
  indexDocument:async(documentId,embed)=>{if(typeof embed!=="function")throw new TypeError("local embedding required");const rows=await call("fc_semantic_index_input",{p_document:documentId});if(!Array.isArray(rows)||!rows.length||rows.length>240)throw Error("invalid index input");let indexed=0;for(const row of rows){if(row.document_id!==documentId||typeof row.body!=="string"||!row.body.trim()||!/^[a-f0-9]{64}$/.test(row.body_sha256)||!Number.isInteger(row.ordinal))throw Error("invalid source");const v=unitVector(await embed(row.body,"passage"));if(await call("fc_semantic_index_put",{p_document:documentId,p_ordinal:row.ordinal,p_hash:row.body_sha256,p_revision:modelRevision,p_vector:v})!==true)throw Error("index rejected");indexed++;}return indexed;}
 });
}

export function createSemanticEngine({embed,store,verifyEvidence,detectLanguage,threshold=0.86,windowOptions={},perWindow=5,maxPairs=1000,log=()=>{}}={}){
 if(typeof embed!=="function"||typeof store?.search!=="function"||typeof verifyEvidence!=="function"||typeof detectLanguage!=="function"||!/^[a-f0-9]{64}$/.test(store.revision??"")||!Number.isFinite(threshold)||threshold<0.5||threshold>1||!Number.isInteger(perWindow)||perWindow<1||perWindow>20||!Number.isInteger(maxPairs)||maxPairs<1||maxPairs>5000)throw new TypeError("invalid semantic configuration");
 return Object.freeze({async analyze(context,document,exact){
  if(!context?.jobId||!context?.leaseToken||!context?.reviewId||!context?.accountId)throw Object.assign(Error("policy denied"),{code:"policy_denied"});
  if(exact?.validated!==true||exact.totalWords!==document?.wordCount||!Array.isArray(exact.intervals))throw Error("exact result required");
  const baseline=unionIntervals(exact.intervals,document.wordCount);if(baseline.matchedWords!==exact.matchedWords)throw Error("exact coverage mismatch");
  const windows=semanticWindows(document,windowOptions),pairs=[],keys=new Map();
  for(const w of windows){
   const q=unitVector(await embed(w.text,"query")),candidates=await store.search(context,q,perWindow);
   if(!Array.isArray(candidates)||candidates.length>perWindow)throw Error("invalid search result");
   const seen=new Set();for(const c of candidates){
    if(!c||typeof c.document_id!=="string"||!Number.isInteger(c.ordinal)||c.ordinal<0)throw Error("invalid vector candidate");
    const key=JSON.stringify([c.document_id,c.ordinal]);if(seen.has(key))throw Error("duplicate vector candidate");seen.add(key);
    keys.set(key,{document_id:c.document_id,ordinal:c.ordinal});if(pairs.length>=maxPairs)throw Object.assign(Error("semantic pair limit"),{code:"quota_exhausted"});
    pairs.push({w,q,key});
   }
  }
  const rows=new Map(),keyList=[...keys.values()];
  for(let i=0;i<keyList.length;i+=200){
   const part=keyList.slice(i,i+200),verified=await verifyEvidence(context,part);
   if(!Array.isArray(verified)||verified.length!==part.length)throw Error("missing evidence");
   const expected=new Set(part.map(c=>JSON.stringify([c.document_id,c.ordinal])));
   for(const r of verified){const k=JSON.stringify([r.document_id,r.ordinal]);if(!expected.delete(k)||!["global","institution"].includes(r.scope)||typeof r.body!=="string"||!r.body.trim()||!Number.isInteger(r.start_char)||!Number.isInteger(r.end_char)||r.end_char-r.start_char!==Array.from(r.body).length||typeof r.title!=="string"||(r.scope==="global"?!/^https?:\/\//i.test(r.source_url??""):r.source_url!==null))throw Error("invalid evidence");rows.set(k,r);}
   if(expected.size)throw Error("missing evidence");
  }
  const passageVectors=new Map(),hits=[];
  for(const p of pairs){
   const row=rows.get(p.key);if(!passageVectors.has(p.key))passageVectors.set(p.key,unitVector(await embed(row.body,"passage")));
   const score=cosine(p.q,passageVectors.get(p.key));if(score<threshold)continue;
   const w=p.w;
   // Exact matches are reported by block 12; do not duplicate fully covered windows.
   const covered=baseline.intervals.reduce((n,[a,b])=>n+Math.max(0,Math.min(b,w.endWord)-Math.max(a,w.startWord)),0);
   if(covered===w.endWord-w.startWord)continue;
   const dl=detectLanguage(w.text)?.language??"und",sl=detectLanguage(row.body)?.language??"und";
   const recognized=["es","en","pt"];const type=recognized.includes(dl)&&recognized.includes(sl)?(dl===sl?"possible-paraphrase":"possible-cross-language-similarity"):"possible-semantic-similarity";
   hits.push({documentId:row.document_id,sourceChunk:row.ordinal,sourceTitle:row.title,sourceUrl:row.source_url,scope:row.scope,matchType:type,score:Math.round(score*10000)/10000,documentLanguage:dl,sourceLanguage:sl,startWord:w.startWord,endWord:w.endWord,documentStart:w.documentStart,documentEnd:w.documentEnd,sourceStart:row.start_char,sourceEnd:row.end_char,documentExcerpt:w.text,sourceExcerpt:row.body});
  }
  const flagged=unionIntervals(hits.map(h=>[h.startWord,h.endWord]),document.wordCount);
  const combined=unionIntervals([...baseline.intervals,...flagged.intervals],document.wordCount);
  const result={validated:true,commercialReady:false,method:"multilingual-e5-small-cosine-v1",modelRevision:store.revision,threshold,exactPercent:exact.percent,semanticFlaggedWords:flagged.matchedWords,additionalFlaggedWords:combined.matchedWords-baseline.matchedWords,semanticEvidence:hits.sort((a,b)=>b.score-a.score||a.startWord-b.startWord),semanticIntervals:flagged.intervals,windowCount:windows.length,candidateCount:keyList.length,scope:"indexed-authorized-candidates",documentOffsetUnit:"utf16-code-unit",sourceOffsetUnit:"unicode-code-point",interpretation:"candidate similarity, not proof of paraphrase or translation"};
  try{log({jobId:context.jobId,windowCount:windows.length,candidateCount:keyList.length,flagCount:hits.length});}catch{}
  return result;
 }});
}
