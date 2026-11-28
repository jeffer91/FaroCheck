// Offline training only: authorized JSONL, one independent group per row per language.
// Do not commit datasets or model artifacts containing private material.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {LANGS,FEATURE_VERSION,FEATURE_NAMES,aiFeatures,scoreFeatures,evaluateScores,passesQuality,validateAiArtifact} from '../modules/core/ai-estimator.mjs';
import {detectLanguage} from '../modules/core/librarian.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('usage: node scripts/train-ai.mjs authorized.jsonl artifact.json');
const raw=await readFile(input,'utf8');if(Buffer.byteLength(raw)>50*1024*1024)throw Error('dataset too large');
const data=raw.split(/\r?\n/).filter(x=>x.trim()).map(x=>JSON.parse(x));
if(data.length>20000)throw Error('dataset row limit');
const groups=new Set(),texts=new Set();
for(const r of data){
 if(!LANGS.includes(r.language)||!['train','calibration','test'].includes(r.split)||![0,1].includes(r.label)||typeof r.group!=='string'||!r.group.trim()||typeof r.authorizationRef!=='string'||!r.authorizationRef.trim()||typeof r.text!=='string')throw Error('invalid dataset record');
 if(groups.has(r.group))throw Error('group reused: use independent authors/source families or generation families across all splits');
 groups.add(r.group);
 const h=digest(r.text.normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase());
 if(texts.has(h))throw Error('duplicate sample');texts.add(h);
 if(detectLanguage(r.text).language!==r.language)throw Error('language mismatch or uncertain language');
 r.features=aiFeatures(r.text,r.language);
}
const models={};
for(const lang of LANGS){
 const rows=data.filter(x=>x.language===lang),train=rows.filter(x=>x.split==='train'),cal=rows.filter(x=>x.split==='calibration'),test=rows.filter(x=>x.split==='test');
 for(const [split,min] of [[train,200],[cal,100],[test,100]])for(const label of [0,1])if(split.filter(x=>x.label===label).length<min)throw Error('insufficient independent samples for '+lang);
 const n=FEATURE_NAMES.length,mean=Array.from({length:n},(_,i)=>train.reduce((s,r)=>s+r.features[i],0)/train.length),scale=mean.map((v,i)=>Math.max(1e-6,Math.sqrt(train.reduce((s,r)=>s+(r.features[i]-v)**2,0)/train.length)));
 const model={mean,scale,weights:Array(n).fill(0),bias:0};
 // Fixed regularized logistic training, balanced classes. No test-driven tuning.
 const classCounts=[train.filter(x=>x.label===0).length,train.filter(x=>x.label===1).length];
 for(let epoch=0;epoch<400;epoch++){
  const grad=Array(n).fill(0);let bias=0;
  for(const r of train){const e=(scoreFeatures(r.features,model)-r.label)*train.length/(2*classCounts[r.label]);bias+=e;for(let i=0;i<n;i++)grad[i]+=e*(r.features[i]-mean[i])/scale[i];}
  for(let i=0;i<n;i++)model.weights[i]-=0.03*(grad[i]/train.length+0.01*model.weights[i]);model.bias-=0.03*bias/train.length;
 }
 const score=rows=>rows.map(r=>({label:r.label,score:scoreFeatures(r.features,model)}));
 const calScores=score(cal),testScores=score(test);
 let chosen=null;
 for(let step=50;step<=100;step++){const threshold=step/100,metrics=evaluateScores(calScores,threshold);if(passesQuality(metrics)&&(!chosen||metrics.recall>chosen.metrics.recall))chosen={threshold,metrics};}
 if(!chosen)throw Error('calibration failed for '+lang);
 const independent=evaluateScores(testScores,chosen.threshold);
 if(!passesQuality(independent))throw Error('held-out test failed for '+lang);
 models[lang]={...model,threshold:chosen.threshold,calibration:chosen.metrics,test:independent};
}
const artifact={featureVersion:FEATURE_VERSION,trainingVersion:'balanced-logistic-v1',datasetSha256:digest(raw),models};
validateAiArtifact(artifact);
await writeFile(output,JSON.stringify(artifact,null,2)+'\n',{flag:'wx',mode:0o600});
console.log('Candidate artifact created; independent provenance review and operator approval required.');
