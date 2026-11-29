// Source for assets/backend.js (bundled with `npm run build:sdk`). Public client only: Firebase Auth + Firestore reads.
// Authoritative writes (credits, reviews, licenses, payments) belong to a trusted server; Firestore rules deny them to clients.
import {initializeApp} from 'firebase/app';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,sendEmailVerification,sendPasswordResetEmail,updateProfile,signOut,GoogleAuthProvider,signInWithPopup,reload} from 'firebase/auth';
import {getFirestore,doc,getDoc,collection,getDocs,query,where,orderBy,limit,writeBatch,serverTimestamp} from 'firebase/firestore/lite';

const PROJECT=/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
export function validatePublicConfig(c){
 if(c?.enabled!==true)return null;
 if(typeof c.projectId!=='string'||!PROJECT.test(c.projectId)||c.authDomain!==c.projectId+'.firebaseapp.com'||typeof c.apiKey!=='string'||!/^AIza[A-Za-z0-9_-]{20,60}$/.test(c.apiKey)||typeof c.appId!=='string'||!/^1:\d+:web:[a-f0-9]+$/.test(c.appId))throw Error('invalid public Firebase config');
 return {projectId:c.projectId,authDomain:c.authDomain,apiKey:c.apiKey,appId:c.appId};
}
const cleanName=n=>String(n||'').trim().slice(0,80);
const toISO=v=>v?.toDate?v.toDate().toISOString():typeof v==='string'?v:null;
const pct=v=>typeof v==='number'&&Number.isFinite(v)?Math.min(100,Math.max(0,v)):null;
const STATUSES=['reserved','completed','failed','expired'];

export function createBackend(publicConfig,{continueUrl}={}){
 const cfg=validatePublicConfig(publicConfig);if(!cfg)return null;
 const app=initializeApp(cfg,'farocheck'),auth=getAuth(app),db=getFirestore(app);
 const action=continueUrl?{url:continueUrl,handleCodeInApp:false}:undefined;
 const view=u=>u?{id:u.uid,email:u.email,displayName:u.displayName||'',verified:u.emailVerified===true}:null;
 async function ensurePersonalAccount(user){
  const index=doc(db,'users',user.uid,'accounts',user.uid);
  if((await getDoc(index)).exists())return;
  const name=cleanName(user.displayName)||'Cuenta personal',b=writeBatch(db),now=serverTimestamp();
  b.set(doc(db,'accounts',user.uid),{type:'personal',name,ownerUid:user.uid,createdAt:now});
  b.set(doc(db,'accounts',user.uid,'members',user.uid),{role:'owner',createdAt:now});
  b.set(index,{type:'personal',name,createdAt:now});
  await b.commit();
 }
 return Object.freeze({
  onUser(cb){return onAuthStateChanged(auth,u=>cb(view(u)))},
  async login(email,password){const {user}=await signInWithEmailAndPassword(auth,email,password);if(!user.emailVerified){await signOut(auth);const e=Error('unverified');e.code='unverified';throw e}return view(user)},
  async register(name,email,password){const {user}=await createUserWithEmailAndPassword(auth,email,password);try{await updateProfile(user,{displayName:cleanName(name)});await sendEmailVerification(user,action)}finally{await signOut(auth)}},
  async resend(email,password){const {user}=await signInWithEmailAndPassword(auth,email,password);try{if(!user.emailVerified)await sendEmailVerification(user,action)}finally{await signOut(auth)}},
  async reset(email){await sendPasswordResetEmail(auth,email,action)},
  async google(){const p=new GoogleAuthProvider();p.setCustomParameters({prompt:'select_account'});const {user}=await signInWithPopup(auth,p);if(!user.emailVerified){await signOut(auth);throw Error('unverified')}return view(user)},
  async updateName(name){const u=auth.currentUser;if(!u)throw Error('not authenticated');await updateProfile(u,{displayName:cleanName(name)});await reload(u);return view(auth.currentUser)},
  async logout(){await signOut(auth)},
  async accounts(){
   const u=auth.currentUser;if(!u?.emailVerified)throw Error('not authenticated');
   await ensurePersonalAccount(u);
   const snap=await getDocs(collection(db,'users',u.uid,'accounts'));
   const rows=[];
   for(const d of snap.docs){
    const data=d.data(),type=data.type==='institution'?'institution':'personal';
    let bal=null;try{const b=await getDoc(doc(db,'accounts',d.id,'balances','current'));if(b.exists())bal=b.data()}catch{}
    const n=k=>Number.isSafeInteger(bal?.[k])&&bal[k]>=0?bal[k]:null;
    // Without a server-issued balance the personal plan shows its policy allowance: 2 free reviews per month, none consumed.
    const allocated=n('allocated')??(type==='personal'?2:0),used=n('used')??0,available=n('available')??Math.max(0,allocated-used);
    rows.push({account_id:d.id,name:cleanName(data.name)||'Cuenta FaroCheck',type,allocated,used,available,next_expiry:toISO(bal?.nextExpiry),serverBalance:Boolean(bal)});
   }
   return rows.sort((a,b)=>a.type===b.type?0:a.type==='personal'?-1:1);
  },
  async history(accountId,status,pageIndex,pageSize=20){
   const u=auth.currentUser;if(!u?.emailVerified)throw Error('not authenticated');
   const parts=[where('userId','==',u.uid)];if(STATUSES.includes(status))parts.push(where('status','==',status));
   const take=(pageIndex+1)*pageSize+1;
   const snap=await getDocs(query(collection(db,'accounts',accountId,'reviews'),...parts,orderBy('createdAt','desc'),limit(Math.min(take,201))));
   const all=snap.docs.map(d=>{const r=d.data();return {id:d.id,status:STATUSES.includes(r.status)?r.status:'failed',created_at:toISO(r.createdAt)||new Date(0).toISOString(),similarity_percent:pct(r.similarityPercent),ai_percent:pct(r.aiPercent),pdf_available:r.pdfAvailable===true,xlsx_available:r.xlsxAvailable===true}});
   const rows=all.slice(pageIndex*pageSize,(pageIndex+1)*pageSize);
   return {rows,hasNext:all.length>(pageIndex+1)*pageSize&&take<=201};
  }
 });
}
