// Server-only document validation, segmentation and private asset loader.
export function normalizeDocument(text){
 if(typeof text!=="string")throw new TypeError("invalid text");
 const cleaned=text.normalize("NFC").replace(/\r\n?/g,"\n").replace(/\u000c/g,"\n\n").replace(/\u00a0/g," ").trim();
 if(!cleaned||/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/u.test(cleaned)||Array.from(cleaned).length>250000||!/\p{L}|\p{N}/u.test(cleaned))throw new TypeError("invalid extracted text");
 return cleaned;
}

export function segmentDocument(text,{windowWords=180,overlapWords=30}={}){
 if(!Number.isInteger(windowWords)||windowWords<1||windowWords>500||!Number.isInteger(overlapWords)||overlapWords<0||overlapWords>=windowWords)throw new TypeError("invalid segmentation");
 const words=[...text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’\-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu)];
 if(!words.length)throw new TypeError("no words");
 const segments=[];
 for(let i=0;i<words.length;i+=windowWords-overlapWords){
  const stop=Math.min(i+windowWords,words.length);
  const start=words[i].index,end=words[stop-1].index+words[stop-1][0].length;
  segments.push({ordinal:segments.length,startChar:start,endChar:end,startWord:i,endWord:stop,text:text.slice(start,end)});
  if(stop===words.length)break;
 }
 return {wordCount:words.length,segments,offsetUnit:"utf16-code-unit"};
}

export function detectFormat(bytes,mime){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>20971520)throw new TypeError("invalid file size");
 const pdf=bytes.length>=5&&[37,80,68,70,45].every((n,i)=>bytes[i]===n);
 const zip=bytes.length>=4&&[80,75,3,4].every((n,i)=>bytes[i]===n);
 if(mime==="application/pdf"&&pdf)return "pdf";
 if(mime==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"&&zip)return "docx";
 if(mime==="text/plain"&&!pdf&&!zip)return "txt";
 throw new TypeError("unsupported format or inconsistent signature");
}

export function createDocumentLoader({rpc,readPrivateAsset,extract,hashBytes,log=()=>{}}={}){
 if(![rpc,readPrivateAsset,extract,hashBytes].every(f=>typeof f==="function"))throw new TypeError("trusted document dependencies required");
 function fault(code,retryable=false){return Object.assign(new Error(code),{code,retryable});}
 async function load(context,scope){
  if(!context?.jobId||!context?.leaseToken||(scope==="review"?!context.reviewId||!context.accountId:!context.assetId))throw fault("policy_denied");
  const {data,error}=await rpc("fc_document_asset",{p_job:context.jobId,p_token:context.leaseToken,p_asset:scope==="global"?context.assetId:null});
  if(error)throw fault("transient_failure",true);
  const a=Array.isArray(data)?data[0]:data;
  if(!a||typeof a.id!=="string"||(scope==="global"&&a.id!==context.assetId)||a.bucket_id!==(scope==="global"?"fc-global-sources":"fc-review-inputs")||typeof a.object_key!=="string"||typeof a.sha256!=="string"||!/^[a-f0-9]{64}$/.test(a.sha256)||!Number.isSafeInteger(a.size_bytes)||a.size_bytes<1||a.size_bytes>20971520)throw fault("policy_denied");
  const bytes=await readPrivateAsset({bucket:a.bucket_id,key:a.object_key,maxBytes:a.size_bytes});
  if(!(bytes instanceof Uint8Array)||bytes.length!==a.size_bytes||await hashBytes(bytes)!==a.sha256)throw fault("invalid_input");
  let format,result,text,seg;
  try{format=detectFormat(bytes,a.mime_type);result=await extract(bytes,format);if(result?.complete!==true)throw new Error("extraction incomplete");text=normalizeDocument(result.text);seg=segmentDocument(text);}
  catch(e){if(e?.code==="dependency_unavailable")throw fault("dependency_unavailable",true);throw fault("invalid_input");}
  try{log({jobId:context.jobId,format,bytes:bytes.length,wordCount:seg.wordCount,segmentCount:seg.segments.length});}catch{}
  return {assetId:a.id,text,format,...seg,extraction:{method:result.method,scope:"extractable-text",pages:result.pages??null}};
 }
 return Object.freeze({loadDocument:c=>load(c,"review"),loadApprovedText:c=>load(c,"global")});
}
