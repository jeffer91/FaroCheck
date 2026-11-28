// Server-only lexical similarity. No external calls or synthetic results in production.
export function wordsWithOffsets(text){
 if(typeof text!=="string")throw new TypeError("invalid text");
 return [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’\-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu)].map(m=>({value:m[0].normalize("NFC").toLowerCase().replace(/’/g,"'"),start:m.index,end:m.index+m[0].length}));
}

export function unionIntervals(intervals,total){
 if(!Number.isInteger(total)||total<1||!Array.isArray(intervals))throw new TypeError("invalid intervals");
 const sorted=intervals.map(r=>{if(!Array.isArray(r)||r.length!==2||!Number.isInteger(r[0])||!Number.isInteger(r[1])||r[0]<0||r[1]>total||r[1]<=r[0])throw new TypeError("invalid interval");return [...r];}).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const merged=[];for(const r of sorted){const prior=merged[merged.length-1];if(prior&&r[0]<=prior[1])prior[1]=Math.max(prior[1],r[1]);else merged.push(r);}
 return {intervals:merged,matchedWords:merged.reduce((n,r)=>n+r[1]-r[0],0)};
}

export function compareText(document,candidates,{minimumWords=8,maxOperations=2000000,maxEvidence=3000}={}){
 if(typeof document?.text!=="string"||!document.text.trim()||document.text.length>500000||!Array.isArray(candidates)||candidates.length>200||!Number.isInteger(minimumWords)||minimumWords<4||minimumWords>30||!Number.isInteger(maxOperations)||maxOperations<1||maxOperations>10000000||!Number.isInteger(maxEvidence)||maxEvidence<1||maxEvidence>10000)throw new TypeError("invalid comparison");
 const tokens=wordsWithOffsets(document.text),total=tokens.length;
 if(!total||document.wordCount!==total)throw new TypeError("word count mismatch");
 const seedMap=new Map(),key=(arr,i)=>arr.slice(i,i+minimumWords).map(w=>w.value).join("\u0001");
 for(let i=0;i<=total-minimumWords;i++){const k=key(tokens,i);const positions=seedMap.get(k);if(positions)positions.push(i);else seedMap.set(k,[i]);}
 const hits=[],sources=new Map(),seen=new Set();let operations=0;
 const tick=()=>{if(++operations>maxOperations)throw Object.assign(new Error("comparison budget exhausted"),{code:"quota_exhausted",retryable:false});};
 for(const c of candidates){
  if(!c||typeof c.document_id!=="string"||!c.document_id||!["global","institution"].includes(c.scope)||typeof c.title!=="string"||!c.title.trim()||typeof c.body!=="string"||!c.body.trim()||Array.from(c.body).length>1200||!Number.isInteger(c.ordinal)||c.ordinal<0||!Number.isInteger(c.start_char)||c.start_char<0||!Number.isInteger(c.end_char)||c.end_char-c.start_char!==Array.from(c.body).length||(c.scope==="global"?(typeof c.source_url!=="string"||!/^https?:\/\//i.test(c.source_url)):c.source_url!==null))throw new TypeError("invalid source evidence");
  const chunkKey=JSON.stringify([c.document_id,c.ordinal]);if(seen.has(chunkKey))throw new TypeError("duplicate source chunk");seen.add(chunkKey);
  const old=sources.get(c.document_id);if(old&&(old.scope!==c.scope||old.title!==c.title||old.url!==c.source_url))throw new TypeError("inconsistent source");
  const source=old??{documentId:c.document_id,scope:c.scope,title:c.title,url:c.source_url,intervals:[]};sources.set(c.document_id,source);
  const st=wordsWithOffsets(c.body);
  const cpAt=new Map();let u=0,p=0;for(const ch of c.body){cpAt.set(u,p++);u+=ch.length;}cpAt.set(u,p);
  for(let j=0;j<=st.length-minimumWords;j++){
   for(const i of seedMap.get(key(st,j))??[]){
    tick();
    // Only maximal left boundary of an identical token run, avoiding repeated expansion of same alignment.
    if(i>0&&j>0&&tokens[i-1].value===st[j-1].value)continue;
    let length=minimumWords;
    while(i+length<total&&j+length<st.length){tick();if(tokens[i+length].value!==st[j+length].value)break;length++;}
    const ds=tokens[i].start,de=tokens[i+length-1].end,ss=st[j].start,se=st[j+length-1].end;
    if(hits.length>=maxEvidence)throw Object.assign(new Error("evidence budget exhausted"),{code:"quota_exhausted",retryable:false});
    hits.push({documentId:c.document_id,sourceChunk:c.ordinal,matchType:"exact-normalized-token-run",startWord:i,endWord:i+length,wordCount:length,documentStart:ds,documentEnd:de,sourceStart:c.start_char+cpAt.get(ss),sourceEnd:c.start_char+cpAt.get(se),documentExcerpt:document.text.slice(ds,de),sourceExcerpt:c.body.slice(ss,se)});
    source.intervals.push([i,i+length]);
   }
  }
 }
 const unique=unionIntervals(hits.map(h=>[h.startWord,h.endWord]),total),percent=Math.round(unique.matchedWords*10000/total)/100;
 const attribution=[...sources.values()].filter(s=>s.intervals.length).map(s=>{const u=unionIntervals(s.intervals,total);return {documentId:s.documentId,scope:s.scope,title:s.title,url:s.url,matchedWords:u.matchedWords,percent:Math.round(u.matchedWords*10000/total)/100};}).sort((a,b)=>b.matchedWords-a.matchedWords||(a.documentId<b.documentId?-1:1));
 hits.sort((a,b)=>a.startWord-b.startWord||b.endWord-a.endWord||(a.documentId<b.documentId?-1:a.documentId>b.documentId?1:0)||a.sourceStart-b.sourceStart);
 return {validated:true,percent,matchedWords:unique.matchedWords,totalWords:total,unmatchedWords:total-unique.matchedWords,intervals:unique.intervals,evidence:hits,sources:attribution,method:"exact-token-run-v1",minimumWords,documentOffsetUnit:"utf16-code-unit",sourceOffsetUnit:"unicode-code-point",scope:"retrieved-authorized-candidates",candidateCount:candidates.length,commercialReady:false};
}

export function createEvidenceVerifier(rpc){
 if(typeof rpc!=="function")throw new TypeError("trusted RPC required");
 return async(context,items)=>{
  if(!context?.jobId||!context?.leaseToken||!context?.reviewId||!Array.isArray(items)||items.length>200)throw Object.assign(Error("invalid evidence request"),{code:"policy_denied"});
  const keys=items.map(c=>({document_id:c?.document_id,ordinal:c?.ordinal}));
  const {data,error}=await rpc("fc_verify_memory_evidence",{p_job:context.jobId,p_token:context.leaseToken,p_keys:keys});
  if(error)throw Object.assign(Error("source verification unavailable"),{code:"transient_failure",retryable:true});
  if(!Array.isArray(data)||data.length!==keys.length)throw Object.assign(Error("source verification failed"),{code:"invalid_result"});
  const wanted=new Set(keys.map(k=>JSON.stringify([k.document_id,k.ordinal])));
  if(wanted.size!==keys.length)throw Object.assign(Error("duplicate evidence request"),{code:"invalid_result"});
  for(const row of data)if(!wanted.delete(JSON.stringify([row.document_id,row.ordinal])))throw Object.assign(Error("unexpected evidence"),{code:"invalid_result"});
  if(wanted.size)throw Object.assign(Error("missing evidence"),{code:"invalid_result"});
  return data;
 };
}

export function createSimilarityEngine({verifyEvidence,options={},log=()=>{}}={}){
 if(typeof verifyEvidence!=="function")throw new TypeError("source verifier required");
 return Object.freeze({async similarity(context,document,sources){
  if(!context?.jobId||!context?.leaseToken||!context?.reviewId||!context?.accountId)throw Object.assign(Error("policy denied"),{code:"policy_denied"});
  if(sources?.verified!==true||!Array.isArray(sources.items)||sources.items.length>200)throw Object.assign(Error("unverified candidates"),{code:"invalid_result"});
  const authoritative=await verifyEvidence(context,sources.items);
  if(!Array.isArray(authoritative)||authoritative.length!==sources.items.length)throw Object.assign(Error("missing source evidence"),{code:"invalid_result"});
  let result;try{result=compareText(document,authoritative,options);}catch(e){if(e?.code==="quota_exhausted")throw e;throw Object.assign(Error("invalid comparison"),{code:"invalid_result"});}
  // Explicitly scoped intermediate metric, not a final plagiarism finding.
  result.coverage={localCandidates:true,external:false,semantic:false,extractionScope:document.extraction?.scope??"unknown"};
  try{log({jobId:context.jobId,matchedWords:result.matchedWords,totalWords:result.totalWords,candidateCount:result.candidateCount,evidenceCount:result.evidence.length});}catch{}
  return result;
 }});
}
