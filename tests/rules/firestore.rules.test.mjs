// Runs inside the Firestore emulator: npm run test:rules (needs Java and network to download the emulator once).
import test, {before, after, beforeEach} from 'node:test';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc, getDoc, setDoc, getDocs, collection, query, where, orderBy, writeBatch, serverTimestamp, deleteDoc, updateDoc} from 'firebase/firestore';

let env;
const rules = readFileSync(new URL('../../firebase/firestore.rules', import.meta.url), 'utf8');
before(async () => { env = await initializeTestEnvironment({projectId: 'demo-farocheck', firestore: {rules}}); });
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const verified = uid => env.authenticatedContext(uid, {email: uid + '@example.com', email_verified: true}).firestore();
const unverified = uid => env.authenticatedContext(uid, {email: uid + '@example.com', email_verified: false}).firestore();

function bootstrap(db, uid, {accountId = uid, type = 'personal', role = 'owner', name = 'Ana'} = {}) {
  const b = writeBatch(db), now = serverTimestamp();
  b.set(doc(db, 'accounts', accountId), {type, name, ownerUid: uid, createdAt: now});
  b.set(doc(db, 'accounts', accountId, 'members', uid), {role, createdAt: now});
  b.set(doc(db, 'users', uid, 'accounts', accountId), {type, name, createdAt: now});
  return b.commit();
}

test('verified user bootstraps own personal account and reads it', async () => {
  const db = verified('alice');
  await assertSucceeds(bootstrap(db, 'alice'));
  await assertSucceeds(getDoc(doc(db, 'accounts', 'alice')));
  await assertSucceeds(getDocs(collection(db, 'users', 'alice', 'accounts')));
  await assertSucceeds(getDoc(doc(db, 'accounts', 'alice', 'balances', 'current')));
});

test('unverified or anonymous users cannot bootstrap or read', async () => {
  await assertFails(bootstrap(unverified('bob'), 'bob'));
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon, 'accounts', 'bob')));
});

test('cannot create an account for another user, an institution, or an elevated role', async () => {
  const db = verified('alice');
  await assertFails(bootstrap(db, 'alice', {accountId: 'someone-else'}));
  await assertFails(bootstrap(db, 'alice', {type: 'institution'}));
  await assertFails(bootstrap(db, 'alice', {role: 'admin'}));
  await assertFails(bootstrap(db, 'alice', {name: 'x'.repeat(81)}));
});

test('partial bootstrap is rejected', async () => {
  const db = verified('alice');
  await assertFails(setDoc(doc(db, 'accounts', 'alice'), {type: 'personal', name: 'Ana', ownerUid: 'alice', createdAt: serverTimestamp()}));
  await assertFails(setDoc(doc(db, 'accounts', 'alice', 'members', 'alice'), {role: 'owner', createdAt: serverTimestamp()}));
});

test('extra fields such as credits are rejected', async () => {
  const db = verified('alice'), b = writeBatch(db), now = serverTimestamp();
  b.set(doc(db, 'accounts', 'alice'), {type: 'personal', name: 'Ana', ownerUid: 'alice', createdAt: now, credits: 999});
  b.set(doc(db, 'accounts', 'alice', 'members', 'alice'), {role: 'owner', createdAt: now});
  b.set(doc(db, 'users', 'alice', 'accounts', 'alice'), {type: 'personal', name: 'Ana', createdAt: now});
  await assertFails(b.commit());
});

test('after bootstrap, clients cannot modify, delete, or write balances and reviews', async () => {
  const db = verified('alice');
  await bootstrap(db, 'alice');
  await assertFails(updateDoc(doc(db, 'accounts', 'alice'), {name: 'Otro'}));
  await assertFails(deleteDoc(doc(db, 'accounts', 'alice', 'members', 'alice')));
  await assertFails(setDoc(doc(db, 'accounts', 'alice', 'balances', 'current'), {allocated: 1000, used: 0, available: 1000}));
  await assertFails(setDoc(doc(db, 'accounts', 'alice', 'reviews', 'r1'), {userId: 'alice', status: 'completed'}));
  await assertFails(bootstrap(db, 'alice'));
});

test('users only see their own reviews and never other accounts', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const admin = ctx.firestore();
    await setDoc(doc(admin, 'accounts', 'org'), {type: 'institution', name: 'Org'});
    await setDoc(doc(admin, 'accounts', 'org', 'members', 'alice'), {role: 'reviewer'});
    await setDoc(doc(admin, 'accounts', 'org', 'reviews', 'a1'), {userId: 'alice', status: 'completed', createdAt: new Date()});
    await setDoc(doc(admin, 'accounts', 'org', 'reviews', 'b1'), {userId: 'bob', status: 'completed', createdAt: new Date()});
  });
  const alice = verified('alice'), bob = verified('bob');
  const reviews = collection(alice, 'accounts', 'org', 'reviews');
  await assertSucceeds(getDocs(query(reviews, where('userId', '==', 'alice'), orderBy('createdAt', 'desc'))));
  await assertFails(getDocs(reviews));
  await assertFails(getDoc(doc(alice, 'accounts', 'org', 'reviews', 'b1')));
  await assertFails(getDoc(doc(bob, 'accounts', 'org')));
  await assertFails(getDocs(collection(alice, 'users', 'bob', 'accounts')));
  await assertFails(getDoc(doc(alice, 'accounts', 'org', 'members', 'bob')));
});
