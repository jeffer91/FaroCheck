// Runs inside the Firestore emulator: npm run test:rules (needs Java and network to download the emulator once).
import test, {before, after, beforeEach} from 'node:test';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc, getDoc, setDoc, getDocs, collection, deleteDoc} from 'firebase/firestore';

let env;
const rules = readFileSync(new URL('../../firebase/firestore.rules', import.meta.url), 'utf8');
const CODE = '33333333-3333-4333-8333-333333333333';
before(async () => { env = await initializeTestEnvironment({projectId: 'demo-farocheck', firestore: {rules}}); });
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'farocheck', CODE), {type: 'report', title: 'Demo', similarityPercent: 18, aiPercent: 32});
    await setDoc(doc(db, 'otra_coleccion_de_ideas', 'x'), {secreto: true});
  });
});

test('anyone can read the farocheck collection without authentication', async () => {
  const anon = env.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(anon, 'farocheck', CODE)));
  await assertSucceeds(getDocs(collection(anon, 'farocheck')));
});

test('nobody can write farocheck from the browser', async () => {
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(setDoc(doc(anon, 'farocheck', CODE), {type: 'report', similarityPercent: 0}));
  await assertFails(setDoc(doc(anon, 'farocheck', 'nuevo'), {type: 'report'}));
  await assertFails(deleteDoc(doc(anon, 'farocheck', CODE)));
});

test('the FaroCheck block grants nothing outside its own collection', async () => {
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon, 'otra_coleccion_de_ideas', 'x')));
});
