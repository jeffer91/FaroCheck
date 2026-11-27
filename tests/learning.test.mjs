import test from 'node:test';
import assert from 'node:assert/strict';
import {createLearningWorker,createLearningStore} from '../modules/core/learning.mjs';
const context={jobId:'j',leaseToken:'l',topic:'education',accountId:null,reviewId:null};
const record={provider:'crossref',providerId:'10.1234/test',doi:'10.1234/test',title:'Synthetic example',url:'https://doi.org/10.1234/test',kind:'metadata',indexable:false,rightsStatus:'unverified'};
function fixture({store={},researcher={},loader}={}){
 const calls=[];
 const s={guard:async()=>true,recordCandidates:async(c,r)=>{calls.push(['metadata',r]);return r.length},listApproved:async()=>[],ingestApproved:async(c,id,text)=>{calls.push(['ingest',id,text]);return {documentId:'d'}},complete:async(c,x)=>{calls.push(['complete',x]);return true},...store};
 const r={discover:async()=>{calls.push(['discover']);return {items:[record],outcomes:[{status:'success'}]}},...researcher};
 return {calls,worker:createLearningWorker({researcher:r,store:s,loadApprovedText:loader})};
}
test('metadata discovery is not authorization or ingestion',async()=>{const f=fixture();const result=await f.worker.learnAuthorizedSources(context);assert.equal(result.processed,0);assert.equal(result.registered,1);assert.ok(!f.calls.some(x=>x[0]==='ingest'))});
test('capacity blocked before network',async()=>{const f=fixture({store:{guard:async()=>false}});await assert.rejects(f.worker.learnAuthorizedSources(context),{code:'quota_exhausted',retryable:true});assert.equal(f.calls.length,0)});
test('private review context rejected',async()=>{const f=fixture();await assert.rejects(f.worker.learnAuthorizedSources({...context,accountId:'private'}),{code:'policy_denied'});assert.equal(f.calls.length,0)});
test('approved asset required and text must match asset id',async()=>{const f=fixture({store:{listApproved:async()=>[{id:'c',asset_id:'a'}]},loader:async()=>({assetId:'other',text:'synthetic'})});await assert.rejects(f.worker.learnAuthorizedSources(context),{code:'invalid_result'});assert.ok(!f.calls.some(x=>x[0]==='ingest'))});
test('authorized staged asset processed through durable store',async()=>{const f=fixture({store:{listApproved:async()=>[{id:'c',asset_id:'a'}]},loader:async()=>({assetId:'a',text:'synthetic'})});assert.equal((await f.worker.learnAuthorizedSources(context)).processed,1);assert.ok(f.calls.some(x=>x[0]==='ingest'))});
test('missing extractor causes retry',async()=>{const f=fixture({store:{listApproved:async()=>[{id:'c',asset_id:'a'}]}});await assert.rejects(f.worker.learnAuthorizedSources(context),{code:'dependency_unavailable',retryable:true})});
test('all providers blocked is not success',async()=>{const f=fixture({researcher:{discover:async()=>({items:[],outcomes:[{status:'blocked'}]})}});await assert.rejects(f.worker.learnAuthorizedSources(context),{code:'dependency_unavailable'})});
test('lost lease cannot claim completion',async()=>{const f=fixture({store:{complete:async()=>false}});await assert.rejects(f.worker.learnAuthorizedSources(context),{code:'lease_lost'})});
test('unverified provider cannot claim source indexable',async()=>{const f=fixture({researcher:{discover:async()=>({items:[{...record,indexable:true}],outcomes:[]})}});await assert.rejects(f.worker.learnAuthorizedSources(context),{code:'invalid_result'})});
test('RPC store passes lease and fails closed',async()=>{const calls=[];const s=createLearningStore(async(n,a)=>{calls.push([n,a]);return {data:true}});await s.guard(context);assert.deepEqual(calls[0],['fc_learning_guard',{p_job:'j',p_token:'l'}]);await assert.rejects(createLearningStore(async()=>({error:{}})).guard(context),{code:'transient_failure'})});
