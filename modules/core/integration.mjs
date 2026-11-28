import {createDocumentLoader} from './documents.mjs';
import {createMemoryAdapter} from './memory.mjs';
import {createLibrarian,detectLanguage} from './librarian.mjs';
import {createSimilarityEngine,createEvidenceVerifier} from './similarity.mjs';
import {createSemanticEngine,createVectorStore} from './semantic.mjs';
import {createAiEstimator} from './ai-estimator.mjs';
import {createPublisher} from './reports.mjs';
import {createReportRpc} from './report-rpc.mjs';
// Composition root for validation only. No automatic job claim, storage or network on import.
export function createHybridSimilarity({exact,semantic}={}){
 if(typeof exact?.similarity!=="function"||typeof semantic?.analyze!=="function")throw TypeError("trusted similarity engines required");
 return Object.freeze({async similarity(context,document,sources){
  const a=await exact.similarity(context,document,sources);
  if(a?.validated!==true||a.totalWords!==document?.wordCount||!Array.isArray(a.evidence)||!Array.isArray(a.intervals)||!Number.isFinite(a.percent)||a.percent<0||a.percent>100)throw Object.assign(Error("exact result invalid"),{code:"invalid_result"});
  const b=await semantic.analyze(context,document,a);
  if(b?.validated!==true||b.exactPercent!==a.percent||!Array.isArray(b.semanticEvidence)||!Array.isArray(b.semanticIntervals)||!Number.isSafeInteger(b.additionalFlaggedWords)||b.additionalFlaggedWords<0||b.additionalFlaggedWords>a.totalWords-a.matchedWords)throw Object.assign(Error("semantic result invalid"),{code:"invalid_result"});
  // Validated shape is not validated coverage or accuracy. Do not count semantic suspicion as copied words.
  return {...a,semantic:b,coverage:{...a.coverage,semantic:true,external:false},commercialReady:false};
 }});
}

export function createReviewAdapters({rpc,readPrivateAsset,extract,hashBytes,embed,modelRevision,loadApprovedArtifact,render,stage,getMetadata,log=()=>{}}={}){
 const document=createDocumentLoader({rpc,readPrivateAsset,extract,hashBytes,log});
 const librarian=createLibrarian({memory:createMemoryAdapter(rpc),log});
 const verifyEvidence=createEvidenceVerifier(rpc);
 const hybrid=createHybridSimilarity({exact:createSimilarityEngine({verifyEvidence,log}),semantic:createSemanticEngine({embed,store:createVectorStore(rpc,modelRevision),verifyEvidence,detectLanguage,log})});
 const ai=createAiEstimator({loadApprovedArtifact,detectLanguage,log});
 const report=createReportRpc(rpc,{getMetadata});
 const publishReview=createPublisher({...report,render,stage,log});
 return Object.freeze({loadDocument:document.loadDocument,retrieveSources:librarian.retrieveSources,similarity:hybrid.similarity,aiEstimate:ai.aiEstimate,publishReview});
}
// Explicit validation only: does not claim, settle, charge or issue a report. Trusted authorized context required.
export async function evaluateForValidation(adapters,context){
 if(!context?.jobId||!context?.leaseToken||!context?.reviewId||!context?.accountId)throw TypeError("authorized review context required");
 const document=await adapters.loadDocument(context);
 const sources=await adapters.retrieveSources(context,document);
 const similarity=await adapters.similarity(context,document,sources);
 const ai=await adapters.aiEstimate(context,document);
 return {document,similarity,ai,commercialReady:false};
}
