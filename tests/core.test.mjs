import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoordinator} from '../modules/core/coordinator.mjs';
import {createQueueAdapter} from '../modules/core/queue-adapter.mjs';
const review={id:'job1',kind:'review',review_id:'r1',account_id:'a1',lease_token:'lease1',attempts:1};
function fixture(job=review,overrides={},settledState=null){
 const calls=[],outcomes=[];
 const queue={claim:async()=>job,settle:async(id,token,outcome)=>{outcomes.push({id,token,...outcome});return settledState??(outcome.success?'succeeded':outcome.retryable?'queued':'failed')}};
 const adapters={loadDocument:async()=>{calls.push('load');return {text:'test only'}},retrieveSources:async()=>{calls.push('sources');return {items:[],verified:true}},similarity:async()=>{calls.push('similarity');return {validated:true,percent:0}},aiEstimate:async()=>{calls.push('ai');return {validated:true,percent:10}},publishReview:async()=>{calls.push('publish');return {committed:true,reviewId:'r1'}},learnAuthorizedSources:async()=>{calls.push('learn');return {committed:true,scope:'global'}},...overrides};
 return {coordinator:createCoordinator({queue,adapters}),calls,outcomes};
}
test('idle queue',async()=>{const f=fixture(null);assert.deepEqual(await f.coordinator.runOnce(),{state:'idle'});assert.equal(f.outcomes.length,0)});
test('both detectors before publication',async()=>{const f=fixture();assert.equal((await f.coordinator.runOnce()).state,'succeeded');assert.deepEqual(f.calls,['load','sources','similarity','ai','publish']);assert.equal(f.outcomes[0].token,'lease1')});
test('invalid AI result never publishes',async()=>{const f=fixture(review,{aiEstimate:async()=>({validated:true,percent:101})});assert.equal((await f.coordinator.runOnce()).state,'failed');assert.ok(!f.calls.includes('publish'))});
test('unverified sources never analyzed',async()=>{const f=fixture(review,{retrieveSources:async()=>({items:[],verified:false})});assert.equal((await f.coordinator.runOnce()).code,'invalid_result');assert.deepEqual(f.calls,['load'])});
test('missing engine retries without publication',async()=>{const f=fixture(review,{aiEstimate:null});assert.equal((await f.coordinator.runOnce()).state,'queued');assert.equal(f.calls.length,0)});
test('temporary quota failure retries',async()=>{const f=fixture(review,{retrieveSources:async()=>{throw Object.assign(new Error('private data'),{code:'quota_exhausted',retryable:true})}});assert.equal((await f.coordinator.runOnce()).code,'quota_exhausted');assert.equal(f.outcomes[0].retryable,true);assert.ok(!f.calls.includes('publish'))});
test('uncommitted result fails',async()=>{const f=fixture(review,{publishReview:async()=>({committed:false,reviewId:'r1'})});assert.equal((await f.coordinator.runOnce()).state,'failed')});
test('learning is global-only',async()=>{const job={id:'learn',kind:'learning',topic:'education',lease_token:'l',attempts:1};const f=fixture(job);assert.equal((await f.coordinator.runOnce()).state,'succeeded');assert.deepEqual(f.calls,['learn']);const bad=fixture({...job,account_id:'a1'});assert.equal((await bad.coordinator.runOnce()).state,'failed');assert.equal(bad.calls.length,0)});
test('lost lease never claimed as success',async()=>{const f=fixture(review,{},'lease_lost');assert.equal((await f.coordinator.runOnce()).state,'lease_lost')});
test('RPC errors propagate',async()=>{const queue=createQueueAdapter(async()=>({error:{message:'private'},data:null}));await assert.rejects(queue.claim(),/queue RPC failed/)});
test('queue adapter claims and settles using exact token',async()=>{const calls=[];const q=createQueueAdapter(async(name,args)=>{calls.push([name,args]);return {data:name==='fc_claim_job'?[review]:'succeeded'}});assert.equal((await q.claim()).id,'job1');await q.settle('job1','lease1',{success:true,retryable:false,code:null});assert.equal(calls[1][1].p_token,'lease1')});
