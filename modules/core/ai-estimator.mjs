import {wordsWithOffsets} from './similarity.mjs';
// Server-only, experimental trainable detector. No heuristic fallback score.
export const LANGS=["es","en","pt"];
export const FEATURE_VERSION="stylometry-v1";
export const FEATURE_NAMES=["typeTokenRatio","meanWordLength","wordLengthStd","sentenceMean","sentenceStd","punctuationRate","digitRate","repeatedBigramRate","paragraphRate","longWordRate","functionWordRate","hapaxRate"];
const FUNCTION_WORDS={"es":"de la el los las un una y o en por para con que se al del su sus como es son","en":"the a an and or of to in on by for with that this is are was were as at it its","pt":"de do da dos das o a os as um uma e ou em por para com que se ao é são"};
export function aiFeatures(text,language){
 if(typeof text!=="string"||!LANGS.includes(language)||text.length>20000)throw new TypeError("invalid feature input");
 const words=wordsWithOffsets(text).map(x=>x.value),n=words.length;if(n<100||n>200)throw new TypeError("unsupported segment length");
 const mean=a=>a.reduce((s,v)=>s+v,0)/a.length,std=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)));};
 const lengths=words.map(w=>Array.from(w).length),counts=new Map(),bigrams=new Set();let repeats=0;
 for(let i=0;i<n;i++){counts.set(words[i],(counts.get(words[i])||0)+1);if(i){const k=words[i-1]+"\u0001"+words[i];if(bigrams.has(k))repeats++;bigrams.add(k);}}
 const sentenceLengths=text.split(/[.!?]+(?:\s|$)/u).map(s=>wordsWithOffsets(s).length).filter(Boolean);
 const sentences=sentenceLengths.length?sentenceLengths:[n],stop=new Set(FUNCTION_WORDS[language].split(" "));
 return [counts.size/n,mean(lengths),std(lengths),mean(sentences),std(sentences),(text.match(/\p{P}/gu)||[]).length/n,(text.match(/\p{N}/gu)||[]).length/n,repeats/(n-1),(text.match(/\n\s*\n/g)||[]).length/n,lengths.filter(x=>x>=9).length/n,words.filter(w=>stop.has(w)).length/n,[...counts.values()].filter(x=>x===1).length/n];
}

export function aiWindows(document){
 if(typeof document?.text!=="string"||document.text.length>500000)throw new TypeError("invalid document");
 const w=wordsWithOffsets(document.text),n=w.length;if(n!==document.wordCount||n<100)throw Object.assign(Error("insufficient analyzable text"),{code:"invalid_input"});
 const count=Math.ceil(n/200);if(count>400)throw Object.assign(Error("AI window budget"),{code:"quota_exhausted"});
 const out=[];for(let i=0;i<count;i++){const startWord=Math.floor(i*n/count),endWord=Math.floor((i+1)*n/count);const start=w[startWord].start,end=w[endWord-1].end;out.push({startWord,endWord,wordCount:endWord-startWord,documentStart:start,documentEnd:end,text:document.text.slice(start,end)});}return out;
}

export function scoreFeatures(features,model){
 const n=FEATURE_NAMES.length;
 if(!Array.isArray(features)||features.length!==n||![model?.mean,model?.scale,model?.weights].every(a=>Array.isArray(a)&&a.length===n&&a.every(Number.isFinite))||model.scale.some(v=>v<=0)||!Number.isFinite(model.bias)||features.some(v=>!Number.isFinite(v)))throw new TypeError("invalid classifier");
 const z=features.reduce((s,x,i)=>s+((x-model.mean[i])/model.scale[i])*model.weights[i],model.bias);
 return 1/(1+Math.exp(-Math.max(-40,Math.min(40,z))));
}

export function wilsonUpper(k,n){
 if(!Number.isInteger(k)||!Number.isInteger(n)||n<=0||k<0||k>n)throw new TypeError("invalid counts");
 const z=1.96,p=k/n;return (p+z*z/(2*n)+z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n)))/(1+z*z/n);
}

export function evaluateScores(rows,threshold){
 if(!Array.isArray(rows)||!Number.isFinite(threshold)||threshold<0||threshold>1)throw new TypeError("invalid evaluation");
 let tp=0,tn=0,fp=0,fn=0;
 for(const r of rows){if(!Number.isFinite(r.score)||r.score<0||r.score>1||![0,1].includes(r.label))throw new TypeError("invalid evaluation row");if(r.label===1){if(r.score>=threshold)tp++;else fn++;}else{if(r.score>=threshold)fp++;else tn++;}}
 const human=tn+fp,ai=tp+fn;if(!human||!ai)throw new TypeError("both classes required");
 return {tp,tn,fp,fn,human,ai,falsePositiveRate:fp/human,falsePositiveUpper95:wilsonUpper(fp,human),recall:tp/ai,precision:tp+fp?tp/(tp+fp):null};
}

export function passesQuality(metrics){
 if(!metrics||![metrics.tp,metrics.tn,metrics.fp,metrics.fn].every(x=>Number.isInteger(x)&&x>=0))return false;
 const human=metrics.tn+metrics.fp,ai=metrics.tp+metrics.fn;
 return human>=100&&ai>=100&&wilsonUpper(metrics.fp,human)<=0.10&&metrics.tp/ai>=0.50;
}

export function validateAiArtifact(artifact){
 if(artifact?.featureVersion!==FEATURE_VERSION||!LANGS.every(l=>Object.hasOwn(artifact.models??{},l)))throw new TypeError("invalid model artifact");
 for(const l of LANGS){const model=artifact.models[l];scoreFeatures(Array(FEATURE_NAMES.length).fill(0),model);if(!Number.isFinite(model.threshold)||model.threshold<0.5||model.threshold>1||!passesQuality(model.calibration)||!passesQuality(model.test))throw new TypeError("quality gate failed");}
 return true;
}

export function createAiEstimator({loadApprovedArtifact,detectLanguage,log=()=>{}}={}){
 if(typeof loadApprovedArtifact!=="function"||typeof detectLanguage!=="function")throw new TypeError("trusted detector dependencies required");
 return Object.freeze({async aiEstimate(context,document){
  if(!context?.jobId||!context?.leaseToken||!context?.reviewId||!context?.accountId)throw Object.assign(Error("policy denied"),{code:"policy_denied"});
  const approved=await loadApprovedArtifact();
  if(approved?.approved!==true||! /^[a-f0-9]{64}$/.test(approved.revision??""))throw Object.assign(Error("approved AI model unavailable"),{code:"dependency_unavailable",retryable:true});
  try{validateAiArtifact(approved.artifact);}catch{throw Object.assign(Error("AI quality gate failed"),{code:"invalid_result"});}
  const windows=aiWindows(document),fragments=[];let flaggedWords=0;
  for(const w of windows){
   const language=detectLanguage(w.text)?.language;
   if(!LANGS.includes(language))throw Object.assign(Error("unsupported or uncertain language"),{code:"invalid_input"});
   const model=approved.artifact.models[language],score=scoreFeatures(aiFeatures(w.text,language),model),flagged=score>=model.threshold;
   if(flagged)flaggedWords+=w.wordCount;
   fragments.push({startWord:w.startWord,endWord:w.endWord,documentStart:w.documentStart,documentEnd:w.documentEnd,wordCount:w.wordCount,language,score:Math.round(score*10000)/10000,threshold:model.threshold,flagged});
  }
  const result={validated:true,commercialReady:false,percent:Math.round(flaggedWords*10000/document.wordCount)/100,flaggedWords,totalWords:document.wordCount,fragments,method:FEATURE_VERSION,modelRevision:approved.revision,offsetUnit:"utf16-code-unit",interpretation:"share of words in flagged segments; not probability of AI authorship or proof",limitations:"Stylometry may confuse human academic writing, edited text and generated text; human review required."};
  try{log({jobId:context.jobId,modelRevision:approved.revision,fragmentCount:fragments.length,totalWords:result.totalWords,flaggedWords});}catch{}
  return result;
 }});
}
