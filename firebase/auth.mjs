import {validateFirebaseConfig} from './policy.mjs';
// Inject official modular Firebase SDK; no network at import or automatic sign-in.
export function createFirebaseAuth({sdk,config}={}){
 const publicConfig=validateFirebaseConfig(config);
 if(!publicConfig)throw Error('Firebase not configured');
 const needed=['initializeApp','getAuth','setPersistence','signInWithEmailAndPassword','createUserWithEmailAndPassword','sendEmailVerification','sendPasswordResetEmail','signOut','onAuthStateChanged','GoogleAuthProvider','signInWithPopup'];
 if(!needed.every(k=>typeof sdk?.[k]==='function')||!sdk.inMemoryPersistence)throw Error('Firebase SDK unavailable');
 const auth=sdk.getAuth(sdk.initializeApp(publicConfig,'farocheck'));
 const ready=sdk.setPersistence(auth,sdk.inMemoryPersistence);
 const verified=async user=>{if(!user?.emailVerified)throw Error('email verification required');return {uid:user.uid,email:user.email,token:await user.getIdToken()}};
 return Object.freeze({
  async login(email,password){await ready;const {user}=await sdk.signInWithEmailAndPassword(auth,email,password);try{return await verified(user)}catch(e){await sdk.signOut(auth);throw e}},
  async register(email,password){await ready;const {user}=await sdk.createUserWithEmailAndPassword(auth,email,password);try{await sdk.sendEmailVerification(user)}finally{await sdk.signOut(auth)}return {verificationRequired:true}},
  async google(){await ready;const {user}=await sdk.signInWithPopup(auth,new sdk.GoogleAuthProvider());try{return await verified(user)}catch(e){await sdk.signOut(auth);throw e}},
  async reset(email){await ready;await sdk.sendPasswordResetEmail(auth,email);},
  async logout(){await ready;await sdk.signOut(auth);}
 });
}
