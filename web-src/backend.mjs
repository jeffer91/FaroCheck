// Source for assets/backend.js (bundled with `npm run build:sdk`). Public, no authentication.
// FaroCheck only uses its own collection inside the shared Firebase project; it never touches other collections.
import {initializeApp} from 'firebase/app';
import {getFirestore,doc,getDoc} from 'firebase/firestore/lite';

export const COLLECTION='farocheck';
const PROJECT=/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const CODE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function validatePublicConfig(c){
 if(c?.enabled!==true)return null;
 if(typeof c.projectId!=='string'||!PROJECT.test(c.projectId)||typeof c.apiKey!=='string'||!/^AIza[A-Za-z0-9_-]{20,60}$/.test(c.apiKey)||typeof c.appId!=='string'||!/^1:\d+:web:[a-f0-9]+$/.test(c.appId))throw Error('invalid public Firebase config');
 return {projectId:c.projectId,apiKey:c.apiKey,appId:c.appId,authDomain:c.authDomain};
}
const pct=v=>typeof v==='number'&&Number.isFinite(v)?Math.min(100,Math.max(0,v)):null;
const toISO=v=>v?.toDate?v.toDate().toISOString():typeof v==='string'&&!Number.isNaN(Date.parse(v))?v:null;
const text=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';

export function createBackend(publicConfig){
 const cfg=validatePublicConfig(publicConfig);if(!cfg)return null;
 const db=getFirestore(initializeApp(cfg,'farocheck'));
 return Object.freeze({
  // Report documents live at farocheck/{verificationCode}. Only published reports exist there.
  async verifyReport(code){
   const id=String(code||'').trim().toLowerCase();if(!CODE.test(id))throw Error('invalid code');
   const snap=await getDoc(doc(db,COLLECTION,id));
   if(!snap.exists())return null;
   const r=snap.data();
   if(r.type!=='report')return null;
   return {code:id,title:text(r.title,160),issuedAt:toISO(r.issuedAt),similarityPercent:pct(r.similarityPercent),aiPercent:pct(r.aiPercent),revoked:r.revoked===true};
  }
 });
}
