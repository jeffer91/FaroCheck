import test from 'node:test';import assert from 'node:assert/strict';import {validateFirebaseConfig,freePeriod,validateGrant} from '../firebase/policy.mjs';
test('disabled until explicit public config',()=>assert.equal(validateFirebaseConfig({enabled:false}),null));
test('reject untrusted auth domain',()=>assert.throws(()=>validateFirebaseConfig({enabled:true,projectId:'farocheck-demo',authDomain:'evil.example'})));
test('month follows Ecuador UTC-5',()=>{assert.equal(freePeriod('2026-12-01T04:59:59Z'),'2026-11');assert.equal(freePeriod('2026-12-01T05:00:00Z'),'2026-12')});
test('credit invariant',()=>{assert.equal(validateGrant({kind:'free',quantity:2,completed:1,reserved:1}),0);assert.throws(()=>validateGrant({kind:'free',quantity:3,completed:0,reserved:0}));assert.throws(()=>validateGrant({kind:'institution',quantity:5,completed:4,reserved:2}))});
