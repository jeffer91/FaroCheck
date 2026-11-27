// Server-only deterministic librarian. No external APIs, no model calls.
const STOP={
  "es": "de del la las el los un una unos unas y o en por para con sin sobre que se es son al como su sus este esta estos estas entre desde hasta a e lo más pero también no muy ser ha han fue fueron tiene tienen según mediante donde cual cuales",
  "en": "the a an and or of to in on by for with without from that this these those is are was were be been as at it its their they we our you your not can may will has have had which when where also than into through",
  "pt": "de do da dos das o a os as um uma uns umas e ou em por para com sem sobre que se é são ao aos como seu sua seus suas este esta estes estas entre desde até mais mas também não muito ser foi foram tem têm segundo mediante onde qual quais"
};
const TAXONOMY={
  "education": "educación enseñanza aprendizaje docente estudiantes currículo pedagogía education teaching learning teacher students curriculum pedagogy educação ensino aprendizagem professor alunos currículo pedagogia",
  "health": "salud medicina pacientes clínica enfermería diagnóstico tratamiento health medicine patient patients clinical nursing diagnosis treatment saúde medicina pacientes clínica enfermagem diagnóstico tratamento",
  "engineering": "ingeniería mecánica electricidad automatización sensores circuitos robótica engineering mechanical electricity automation sensors circuits robotics engenharia mecânica eletricidade automação sensores circuitos robótica",
  "computing": "software programación algoritmos informática datos ciberseguridad computación programming algorithms computer data cybersecurity computing programação algoritmos informática dados cibersegurança computação",
  "business": "administración contabilidad finanzas marketing ventas empresas gestión business accounting finance marketing sales management administração contabilidade finanças vendas empresas gestão",
  "social_sciences": "sociología sociedad cultura política psicología comunidad economía sociology society culture politics psychology community economics sociologia sociedade cultura política psicologia comunidade economia",
  "law": "derecho legislación jurídico constitución judicial contrato ley law legislation legal constitution judicial contract direito legislação jurídico constituição judicial contrato lei",
  "natural_sciences": "biología química física ecología biodiversidad moléculas biology chemistry physics ecology biodiversity molecules biologia química física ecologia biodiversidade moléculas",
  "environment": "ambiente ambiental clima contaminación sostenibilidad residuos environment environmental climate pollution sustainability waste ambiente ambiental clima poluição sustentabilidade resíduos",
  "humanities": "historia filosofía literatura lenguaje lingüística arte history philosophy literature language linguistics art história filosofia literatura linguagem linguística arte"
};
export function tokenize(text){return (text.normalize("NFC").toLowerCase().match(/\p{L}[\p{L}\p{M}\p{N}-]*/gu)||[]);}

export function detectLanguage(text){
 const words=tokenize(text), sets=Object.fromEntries(Object.entries(STOP).map(([k,v])=>[k,new Set(v.split(" "))]));
 const scores=Object.entries(sets).map(([lang,set])=>({lang,score:words.reduce((n,w)=>n+Number(set.has(w)),0)})).sort((a,b)=>b.score-a.score);
 const [best,second]=scores;const confidence=best.score? (best.score-second.score)/best.score:0;
 return {language:best.score>=4&&confidence>=0.20?best.lang:"und",confidence,method:"stopword-heuristic-v1"};
}

export function classifyDocument(text,languageHint=null){
 if(typeof text!=="string"||!text.trim()||text.length>500000)throw new TypeError("invalid document");
 if(languageHint!==null&&!["es","en","pt","und"].includes(languageHint))throw new TypeError("invalid language hint");
 const detected=detectLanguage(text), language=languageHint&&languageHint!=="und"?languageHint:detected.language;
 const words=new Set(tokenize(text));
 const topics=Object.entries(TAXONOMY).map(([topic,terms])=>({topic,score:[...new Set(terms.split(" "))].reduce((n,w)=>n+Number(words.has(w)),0)})).filter(x=>x.score>=2).sort((a,b)=>b.score-a.score||(a.topic<b.topic?-1:1)).slice(0,3);
 return {language,languageMethod:languageHint&&languageHint!=="und"?"trusted-hint":detected.method,languageConfidence:languageHint&&languageHint!=="und"?null:detected.confidence,topics,classificationMethod:"keyword-taxonomy-v1"};
}

export function planQueries(text,classification,{maxQueries=24,perQueryLimit=20}={}){
 if(!Number.isInteger(maxQueries)||maxQueries<1||maxQueries>60||!Number.isInteger(perQueryLimit)||perQueryLimit<1||perQueryLimit>50)throw new TypeError("invalid search budget");
 if(typeof text!=="string"||!text.trim()||text.length>500000)throw new TypeError("invalid document");
 const stop=new Set(Object.values(STOP).flatMap(s=>s.split(" ")));
 const words=tokenize(text), content=words.filter(w=>w.length>=4&&w.length<=48&&!stop.has(w)), counts=new Map();
 for(const w of content)counts.set(w,(counts.get(w)||0)+1);
 const queries=[],seen=new Set();
 function add(query,language=null,topic=null,strategy="lexical"){
  if(!query||queries.length>=maxQueries)return;
  const key=JSON.stringify([query,language,topic]);if(seen.has(key))return;seen.add(key);
  queries.push({query,language,topic,limit:perQueryLimit,strategy});
 }
 // Cover different regions rather than only the first page. Prefer contiguous pairs for lexical AND.
 const regions=Math.min(Math.max(1,Math.ceil(words.length/120)),Math.max(1,Math.floor(maxQueries/2)));
 for(let i=0;i<regions;i++){
  const segment=words.slice(Math.floor(i*words.length/regions),Math.floor((i+1)*words.length/regions));
  const candidates=[];
  for(let j=0;j<segment.length-1;j++){const a=segment[j],b=segment[j+1];if(a!==b&&a.length>=4&&b.length>=4&&a.length<=48&&b.length<=48&&!stop.has(a)&&!stop.has(b))candidates.push({q:a+" "+b,weight:1/(counts.get(a)||1)+1/(counts.get(b)||1)});}
  candidates.sort((a,b)=>b.weight-a.weight);
  if(candidates.length)add(candidates[0].q,null,null,"region-pair");
  const single=segment.filter(w=>counts.has(w)).sort((a,b)=>counts.get(a)-counts.get(b))[0];
  if(single)add(single,null,null,"region-term");
 }
 const ranked=[...counts].sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1));
 const lang=classification?.language==="und"?null:classification?.language??null;
 const topic=classification?.topics?.[0]?.topic??null;
 if(ranked.length&&topic)add(ranked[0][0],lang,topic,"topic-term");
 for(const [w] of ranked.slice(0,12))add(w,null,null,"frequency-term");
 // Short words / names still get a local fallback; no query leaves the private backend.
 if(!queries.length){const fallback=words.find(w=>w.length<=48&&!stop.has(w))??words.find(w=>w.length<=48);if(fallback)add(fallback);}
 return {queries,regionCount:regions,wordCount:words.length,method:"bounded-lexical-v1",maxQueries,perQueryLimit};
}

export function rankCandidates(rows,queryTerms,limit=100){
 if(!Number.isInteger(limit)||limit<1||limit>200)throw new TypeError("invalid candidate limit");
 const relevant=new Set(queryTerms.flatMap(tokenize)),seen=new Map();
 for(const row of rows){
  if(!row||typeof row.document_id!=="string"||!["global","institution"].includes(row.scope)||typeof row.body!=="string"||!row.body.trim()||!Number.isInteger(row.ordinal)||row.ordinal<0||!Number.isInteger(row.start_char)||row.start_char<0||!Number.isInteger(row.end_char)||row.end_char-row.start_char!==Array.from(row.body).length||typeof row.rank!=="number"||!Number.isFinite(row.rank)||row.rank<0)throw new Error("invalid memory candidate");
  const key=row.document_id+":"+row.ordinal;
  const words=new Set(tokenize(row.body));let overlap=0;for(const term of relevant)if(words.has(term))overlap++;
  const prior=seen.get(key);
  if(prior&&(prior.body!==row.body||prior.scope!==row.scope||prior.start_char!==row.start_char||prior.end_char!==row.end_char))throw new Error("inconsistent memory candidate");
  const value={...row,rank:Math.max(prior?.rank??0,row.rank),retrievalHits:(prior?.retrievalHits??0)+1,termOverlap:overlap};
  seen.set(key,value);
 }
 return [...seen.values()].sort((a,b)=>b.termOverlap-a.termOverlap||b.retrievalHits-a.retrievalHits||b.rank-a.rank||(a.document_id<b.document_id?-1:a.document_id>b.document_id?1:0)||a.ordinal-b.ordinal).slice(0,limit);
}

export function createLibrarian({memory,maxQueries=24,perQueryLimit=20,maxCandidates=100,log=()=>{}}={}){
 if(typeof memory?.search!=="function")throw new TypeError("trusted memory required");
 return Object.freeze({async retrieveSources(context,document){
  if(!context?.jobId||!context?.leaseToken||!context?.reviewId||!context?.accountId)throw Object.assign(new Error("policy denied"),{code:"policy_denied",retryable:false});
  const classification=classifyDocument(document?.text,document?.language??null);
  const plan=planQueries(document.text,classification,{maxQueries,perQueryLimit});
  if(!plan.queries.length)throw Object.assign(new Error("no searchable words"),{code:"invalid_input",retryable:false});
  const rows=[];
  for(const q of plan.queries){
   let matches;try{matches=await memory.search(context,q.query,{limit:q.limit,language:q.language,topic:q.topic});}
   catch{throw Object.assign(new Error("memory unavailable"),{code:"transient_failure",retryable:true});}
   if(!Array.isArray(matches)||matches.length>q.limit)throw Object.assign(new Error("invalid memory response"),{code:"invalid_result"});
   rows.push(...matches);
  }
  let items;try{items=rankCandidates(rows,plan.queries.map(q=>q.query),maxCandidates);}catch{throw Object.assign(new Error("invalid memory candidates"),{code:"invalid_result"});}
  const diagnostics={classification,queryCount:plan.queries.length,regionCount:plan.regionCount,wordCount:plan.wordCount,rawCandidateCount:rows.length,uniqueReturned:items.length,method:plan.method,scope:"authorized-local-memory",externalCoverage:false,semanticCoverage:false};
  // No query, title, excerpt or personal information in telemetry.
  try{log({jobId:context.jobId,queryCount:diagnostics.queryCount,rawCandidateCount:rows.length,uniqueReturned:items.length,method:plan.method});}catch{}
  // verified means candidate response structurally validated from trusted memory, NOT a proven match or complete source coverage.
  // A later retrieval orchestrator must combine authorized external sources and evidence checks before real reports.
  return {items,verified:true,diagnostics};
 }});
}
