import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('./render.py',import.meta.url));
// Local process; deploy only in isolated, resource-limited worker with verified dependencies.
export function createLocalReportRenderer({python='python3',fontPath='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'}={}){
 return report=>new Promise((resolve,reject)=>{
  let body;try{body=Buffer.from(JSON.stringify(report));if(body.length>16*1024*1024)throw Error();}catch{reject(Object.assign(Error('invalid report input'),{code:'invalid_result'}));return}
  const child=spawn(python,['-I',script],{stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH||'/usr/bin:/bin',LANG:'C.UTF-8',PYTHONIOENCODING:'utf-8',FAROCHECK_REPORT_FONT:fontPath}});
  let done=false,n=0;const chunks=[];
  const fail=(code)=>{if(done)return;done=true;clearTimeout(timer);child.kill('SIGKILL');reject(Object.assign(Error(code),{code}));};
  const timer=setTimeout(()=>fail('dependency_unavailable'),60000);
  child.on('error',()=>fail('dependency_unavailable'));
  child.stdout.on('data',b=>{n+=b.length;if(n>57*1024*1024){fail('invalid_result');return}chunks.push(b)});
  child.stdin.on('error',()=>{});
  child.on('close',code=>{if(done)return;done=true;clearTimeout(timer);try{
   if(code!==0)throw Error();const data=JSON.parse(Buffer.concat(chunks).toString('utf8')),out={};
   for(const k of ['pdf','xlsx']){if(typeof data[k]!=='string'||! /^[A-Za-z0-9+/]+={0,2}$/.test(data[k]))throw Error();const b=Buffer.from(data[k],'base64');if(!b.length||b.length>20971520||b.toString('base64')!==data[k])throw Error();out[k]=new Uint8Array(b);}
   resolve(out);
  }catch{reject(Object.assign(Error('report generation failed'),{code:'invalid_result'}))}});
  child.stdin.end(body);
 });
}
