import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeDocument,segmentDocument,detectFormat,createDocumentLoader} from '../modules/core/documents.mjs';
const mime='text/plain',bytes=new TextEncoder().encode('Uno dos tres cuatro cinco seis'),hash='a'.repeat(64),ctx={jobId:'j',leaseToken:'l',reviewId:'r',accountId:'a'};
test('normalizes Unicode and preserves content',()=>assert.equal(normalizeDocument(' cafe\u0301\r\ntexto '),'café\ntexto'));
test('rejects empty, binary and oversize',()=>{for(const s of ['','\0','x'.repeat(250001)])assert.throws(()=>normalizeDocument(s))});
test('overlap and exact offsets',()=>{const s=segmentDocument('uno dos tres cuatro cinco seis',{windowWords:3,overlapWords:1});assert.equal(s.wordCount,6);assert.deepEqual(s.segments.map(v=>v.text),['uno dos tres','tres cuatro cinco','cinco seis']);assert.equal(s.segments[1].startWord,2)});
test('format signature validation',()=>{assert.equal(detectFormat(bytes,mime),'txt');assert.throws(()=>detectFormat(bytes,'application/pdf'));assert.equal(detectFormat(new Uint8Array([37,80,68,70,45]),'application/pdf'),'pdf')});
function loader(overrides={}){return createDocumentLoader({rpc:async()=>({data:[{id:'asset',bucket_id:'fc-review-inputs',object_key:'a/r',mime_type:mime,size_bytes:bytes.length,sha256:hash}]}),readPrivateAsset:async()=>bytes,hashBytes:async()=>hash,extract:async()=>({complete:true,text:'Uno dos tres cuatro cinco seis',method:'test'}),...overrides})}
test('authorized text reaches coordinator',async()=>{const d=await loader().loadDocument(ctx);assert.equal(d.wordCount,6);assert.equal(d.assetId,'asset')});
test('missing or wrong hash fails closed',async()=>{await assert.rejects(loader({hashBytes:async()=> 'b'.repeat(64)}).loadDocument(ctx),{code:'invalid_input'})});
test('partial extraction rejected',async()=>{await assert.rejects(loader({extract:async()=>({complete:false,text:'one'})}).loadDocument(ctx),{code:'invalid_input'})});
test('missing lease or cross-scope asset rejected',async()=>{await assert.rejects(loader().loadDocument({...ctx,leaseToken:null}),{code:'policy_denied'});await assert.rejects(loader().loadApprovedText({jobId:'j',leaseToken:'l',assetId:'asset'}),{code:'policy_denied'})});
