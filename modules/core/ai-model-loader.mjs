import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {validateAiArtifact} from './ai-estimator.mjs';
// Trusted operator-provided manifest, not user configuration or a model's self-approval.
export function createApprovedAiLoader({artifactPath,approvedSha256,approvalRef}={}){
 return async()=>{
  if(typeof artifactPath!=='string'||!/^[a-f0-9]{64}$/.test(approvedSha256??'')||typeof approvalRef!=='string'||!approvalRef.trim())return null;
  try{
   const bytes=await readFile(artifactPath);
   if(bytes.length>1000000||createHash('sha256').update(bytes).digest('hex')!==approvedSha256)return null;
   const artifact=JSON.parse(bytes.toString('utf8'));validateAiArtifact(artifact);
   return {approved:true,revision:approvedSha256,artifact};
  }catch{return null}
 };
}
