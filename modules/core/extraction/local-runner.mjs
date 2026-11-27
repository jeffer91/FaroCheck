import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('./extract.py',import.meta.url));
export const sha256Bytes=bytes=>createHash('sha256').update(bytes).digest('hex');
// Deploy only in network-disabled, non-root, resource-limited worker. No user-supplied paths.
export function createLocalExtractor({python='python3'}={}){
 return (bytes,format)=>new Promise((resolve,reject)=>{
  if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>20971520||!['pdf','docx','txt'].includes(format)){reject(new Error('invalid input'));return}
  const child=spawn(python,['-I',script,format],{stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH||'/usr/bin:/bin',LANG:'C.UTF-8',PYTHONIOENCODING:'utf-8'}});
  const chunks=[];let count=0,finished=false;
  const fail=(code)=>{if(finished)return;finished=true;clearTimeout(timer);child.kill('SIGKILL');reject(Object.assign(new Error(code),{code}));};
  const timer=setTimeout(()=>fail('invalid_input'),25000);
  child.on('error',()=>fail('dependency_unavailable'));
  child.stdout.on('data',b=>{count+=b.length;if(count>3000000){fail('invalid_input');return}chunks.push(b)});
  child.stdin.on('error',()=>{/* close event determines outcome */});
  child.on('close',code=>{if(finished)return;finished=true;clearTimeout(timer);try{const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(code!==0||result.complete!==true)throw Object.assign(new Error('extraction failed'),{code:result.error==='dependency_unavailable'?'dependency_unavailable':'invalid_input'});resolve(result)}catch(e){reject(e)}});
  child.stdin.end(bytes);
 });
}
