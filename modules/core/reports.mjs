import {wordsWithOffsets,unionIntervals} from './similarity.mjs';
// Server-only, final report gate. The existing experimental engines deliberately cannot pass.
export function buildReport({reviewId,verificationCode,document,similarity,ai,semantic,language="es",title,issuedAt,release}){
 const fault=()=>Object.assign(Error("report validation failed"),{code:"invalid_result"});
 const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 if(!uuid(reviewId)||!uuid(verificationCode)||!["es","en","pt"].includes(language)||typeof title!=="string"||!title.trim()||title.length>500||typeof issuedAt!=="string"||!Number.isFinite(Date.parse(issuedAt)))throw fault();
 if(release?.approved!==true||!uuid(release.id)||document?.extraction?.coverageValidated!==true||similarity?.commercialReady!==true||ai?.commercialReady!==true||semantic?.commercialReady!==true||similarity?.coverage?.external!==true||similarity?.coverage?.semantic!==true)throw fault();
 const n=document.wordCount;if(!Number.isInteger(n)||n<100||typeof document.text!=="string"||wordsWithOffsets(document.text).length!==n||similarity.totalWords!==n||ai.totalWords!==n||similarity.validated!==true||ai.validated!==true||semantic.validated!==true||semantic.modelRevision!==release.semanticRevision||ai.modelRevision!==release.aiRevision||similarity.method!==release.similarityMethod)throw fault();
 const words=wordsWithOffsets(document.text);
 const validRange=(a,b)=>Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&b>a&&b<=n;
 function checkExcerpt(h){return validRange(h.startWord,h.endWord)&&h.documentStart===words[h.startWord].start&&h.documentEnd===words[h.endWord-1].end&&h.documentExcerpt===document.text.slice(h.documentStart,h.documentEnd)&&typeof h.sourceExcerpt==="string"&&h.sourceExcerpt.trim()&&Number.isInteger(h.sourceStart)&&Number.isInteger(h.sourceEnd)&&h.sourceStart>=0&&h.sourceEnd>h.sourceStart&&Array.from(h.sourceExcerpt).length===h.sourceEnd-h.sourceStart;}
 if(!Array.isArray(similarity.evidence)||similarity.evidence.length>3000||!Array.isArray(similarity.sources)||similarity.sources.length>200||!Array.isArray(semantic.semanticEvidence)||semantic.semanticEvidence.length>1000||!Array.isArray(ai.fragments)||ai.fragments.length>400)throw fault();
 const sourceMap=new Map();
 for(const s of similarity.sources){if(!uuid(s.documentId)||sourceMap.has(s.documentId)||typeof s.title!=="string"||!s.title.trim()||!["global","institution"].includes(s.scope)||(s.scope==="global"?!/^https?:\/\//i.test(s.url??""):s.url!==null))throw fault();sourceMap.set(s.documentId,s);}
 for(const h of similarity.evidence){if(!checkExcerpt(h)||!sourceMap.has(h.documentId)||h.matchType!=="exact-normalized-token-run"||h.wordCount!==h.endWord-h.startWord)throw fault();}
 const union=unionIntervals(similarity.evidence.map(h=>[h.startWord,h.endWord]),n);
 const percent=count=>Math.round(count*10000/n)/100;
 if(union.matchedWords!==similarity.matchedWords||percent(union.matchedWords)!==similarity.percent||JSON.stringify(union.intervals)!==JSON.stringify(similarity.intervals))throw fault();
 for(const s of sourceMap.values()){const u=unionIntervals(similarity.evidence.filter(h=>h.documentId===s.documentId).map(h=>[h.startWord,h.endWord]),n);if(!u.matchedWords||u.matchedWords!==s.matchedWords||percent(u.matchedWords)!==s.percent)throw fault();}
 for(const h of semantic.semanticEvidence){if(!checkExcerpt(h)||!uuid(h.documentId)||typeof h.sourceTitle!=="string"||!h.sourceTitle.trim()||!["global","institution"].includes(h.scope)||(h.scope==="global"?!/^https?:\/\//i.test(h.sourceUrl??""):h.sourceUrl!==null)||!["possible-paraphrase","possible-cross-language-similarity","possible-semantic-similarity"].includes(h.matchType)||!Number.isFinite(h.score)||h.score<0||h.score>1)throw fault();}
 const sem=unionIntervals(semantic.semanticEvidence.map(h=>[h.startWord,h.endWord]),n),both=unionIntervals([...union.intervals,...sem.intervals],n);
 if(semantic.exactPercent!==similarity.percent||sem.matchedWords!==semantic.semanticFlaggedWords||both.matchedWords-union.matchedWords!==semantic.additionalFlaggedWords||JSON.stringify(sem.intervals)!==JSON.stringify(semantic.semanticIntervals))throw fault();
 let next=0,flagged=0;
 for(const f of ai.fragments){if(!validRange(f.startWord,f.endWord)||f.startWord!==next||f.wordCount!==f.endWord-f.startWord||f.documentStart!==words[f.startWord].start||f.documentEnd!==words[f.endWord-1].end||!["es","en","pt"].includes(f.language)||!Number.isFinite(f.score)||f.score<0||f.score>1||!Number.isFinite(f.threshold)||f.threshold<0.5||f.threshold>1||typeof f.flagged!=="boolean"||Math.abs(f.score-f.threshold)>0.0001&&f.flagged!==(f.score>=f.threshold))throw fault();next=f.endWord;if(f.flagged)flagged+=f.wordCount;}
 if(next!==n||flagged!==ai.flaggedWords||percent(flagged)!==ai.percent)throw fault();
 return {schemaVersion:1,reviewId,verificationCode,language,title,issuedAt,releaseId:release.id,totalWords:n,similarityPercent:similarity.percent,matchedWords:union.matchedWords,aiPercent:ai.percent,aiFlaggedWords:flagged,semanticFlaggedWords:sem.matchedWords,additionalSemanticWords:both.matchedWords-union.matchedWords,sources:similarity.sources,exactEvidence:similarity.evidence,semanticEvidence:semantic.semanticEvidence,aiFragments:ai.fragments.map(f=>({...f,excerpt:document.text.slice(f.documentStart,f.documentEnd)})),methods:{exact:similarity.method,semantic:semantic.method,semanticRevision:semantic.modelRevision,ai:ai.method,aiRevision:ai.modelRevision},scope:{extraction:document.extraction.scope,sourceCoverage:"validated-authorized-sources"}};
}

export function createPublisher({prepare,render,stage,commit,log=()=>{}}={}){
 if(![prepare,render,stage,commit].every(x=>typeof x==="function"))throw new TypeError("trusted publisher dependencies required");
 return async(context,results,document)=>{
  if(!context?.jobId||!context?.leaseToken||!context?.reviewId||!context?.accountId)throw Object.assign(Error("policy denied"),{code:"policy_denied"});
  const meta=await prepare(context);
  if(meta?.completed===true)return {committed:true,reviewId:context.reviewId};
  if(!meta?.release?.approved)throw Object.assign(Error("release unavailable"),{code:"dependency_unavailable",retryable:true});
  const report=buildReport({...meta,document,reviewId:context.reviewId,similarity:results.similarity,ai:results.ai,semantic:results.similarity.semantic});
  const output=await render(report);
  if(!output||!["pdf","xlsx"].every(k=>output[k] instanceof Uint8Array&&output[k].length>4&&output[k].length<=20971520)||![37,80,68,70,45].every((b,i)=>output.pdf[i]===b)||![80,75,3,4].every((b,i)=>output.xlsx[i]===b))throw Object.assign(Error("invalid report files"),{code:"invalid_result"});
  const staged=await stage(context,report,output);
  if(!staged?.pdfAsset||!staged?.xlsxAsset||staged.pdfAsset===staged.xlsxAsset)throw Object.assign(Error("report staging failed"),{code:"invalid_result"});
  const result=await commit(context,report,staged);
  if(result!=="completed")throw Object.assign(Error("publication not committed"),{code:"transient_failure",retryable:true});
  try{log({jobId:context.jobId,event:"report_published"});}catch{}
  return {committed:true,reviewId:context.reviewId};
 };
}
