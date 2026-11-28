'use strict';
const {app,BrowserWindow,ipcMain,dialog}=require('electron');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs/promises');
const {projectConfig,isUuid,safeReportUrl,fileKind,normalizeBalance,normalizeHistory}=require('./policy.cjs');
const config=projectConfig(require('./config.cjs'));
const page=path.join(__dirname,'renderer.html'),pageUrl=pathToFileURL(page).href;
let win=null,session=null,selected=null,epoch=0,busy=false;
function clear(){session=null;selected=null;epoch++;}
function token(){if(!session||session.expires<=Date.now()+5000){clear();throw Error('session_expired')}return session.token;}
async function readBounded(response,max){
 const reader=response.body?.getReader();if(!reader)throw Error('network_error');
 const chunks=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>max){await reader.cancel();throw Error('response_limit')}chunks.push(Buffer.from(value));}}finally{reader.releaseLock()}
 return Buffer.concat(chunks,n);
}
async function api(endpoint,{body,access=null}={}){
 if(!config)throw Error('not_configured');
 const headers={apikey:config.publicKey,Accept:'application/json','Cache-Control':'no-store'};
 if(access)headers.Authorization='Bearer '+access;
 if(body!==undefined)headers['Content-Type']='application/json';
 if(endpoint==='/functions/v1/report-download')headers.Origin='app://farocheck';
 const r=await fetch(config.origin+endpoint,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!r.ok){await r.body?.cancel();throw Error(r.status===401?'session_expired':'server_error')}
 return JSON.parse((await readBounded(r,2*1024*1024)).toString('utf8'));
}
const rpc=(name,body={})=>api('/rest/v1/rpc/'+name,{body,access:token()});
async function accounts(){
 const marker=epoch,rows=normalizeBalance(await rpc('my_balances')),result=[];
 // Existing membership and verified-license RPC remains authoritative. Personal accounts are not included.
 for(const r of rows){const detail=await rpc('fc_institution_overview',{p_account:r.id});if(detail&&['reviewer','admin'].includes(detail.role)&&Array.isArray(detail.licenses)&&detail.licenses.length<=20){result.push({...r,active:detail.licenses.some(l=>l.status==='active'),role:detail.role,expires:detail.licenses.find(l=>l.status==='active')?.ends_at??null});}}
 if(marker!==epoch)throw Error('session_expired');return result;
}
async function requireInstitution(id,active=false){if(!isUuid(id))throw Error('invalid_account');const r=(await accounts()).find(a=>a.id===id);if(!r||active&&!r.active)throw Error('account_denied');return r;}
function trusted(event){return !!win&&!win.isDestroyed()&&event.sender===win.webContents&&event.senderFrame===win.webContents.mainFrame&&event.senderFrame.url===pageUrl;}
function handle(name,fn){
 ipcMain.handle('fc:'+name,async(event,...args)=>{
  if(!trusted(event)||busy)return {ok:false,error:'denied'};
  busy=true;try{return {ok:true,data:await fn(...args)}}catch(e){const code=e?.message;const known=['not_configured','session_expired','invalid_input','account_denied','invalid_account','download_disabled','download_failed','file_exists','file_invalid','server_error','network_error'];if(code==='session_expired')clear();return {ok:false,error:known.includes(code)?code:'operation_failed'};}finally{busy=false}
 });
}
handle('status',()=>({configured:!!config,downloads:config?.downloads===true,analysis:false,version:app.getVersion()}));
handle('login',async(email,password)=>{
 if(!config)throw Error('not_configured');clear();
 if(typeof email!=='string'||email.length>254||!email.includes('@')||typeof password!=='string'||password.length<1||password.length>128)throw Error('invalid_input');
 const auth=await api('/auth/v1/token?grant_type=password',{body:{email:email.trim(),password}});
 if(typeof auth.access_token!=='string'||!Number.isFinite(auth.expires_in)||auth.expires_in<=10)throw Error('invalid_input');
 const user=await api('/auth/v1/user',{access:auth.access_token});
 if(!isUuid(user?.id)||!user.email_confirmed_at)throw Error('account_denied');
 session={token:auth.access_token,expires:Date.now()+Math.min(auth.expires_in,3600)*1000,userId:user.id};
 try{return {accounts:await accounts()}}catch(e){clear();throw e}
});
handle('logout',async()=>{const previous=session;clear();if(previous&&config){try{await api('/auth/v1/logout?scope=local',{body:{},access:previous.token})}catch{/* local session always discarded; access token expires server-side */}}return true;});
handle('accounts',accounts);
handle('history',async(id,page=0)=>{
 await requireInstitution(id);if(!Number.isInteger(page)||page<0||page>5000)throw Error('invalid_input');
 const rows=normalizeHistory(await rpc('fc_my_review_history',{p_account:id,p_status:'all',p_offset:page*20}));return {rows:rows.slice(0,20),hasNext:rows.length>20};
});
handle('select',async id=>{
 selected=null;await requireInstitution(id,true);
 const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'PDF / DOCX / TXT',extensions:['pdf','docx','txt']}]});
 if(r.canceled||r.filePaths.length!==1)return null;
 const file=r.filePaths[0],st=await fs.lstat(file),name=path.basename(file),kind=fileKind(name,st.size);
 if(!st.isFile()||st.isSymbolicLink()||!kind)throw Error('file_invalid');
 // No bytes are read/uploaded yet. Never return local paths to renderer.
 selected={file,id,size:st.size,mtime:st.mtimeMs};return {name,size:st.size,kind};
});
handle('download',async(id,review,format)=>{
 if(!config?.downloads)throw Error('download_disabled');
 await requireInstitution(id);if(!isUuid(review)||!['pdf','xlsx'].includes(format))throw Error('invalid_input');
 // Owner authorization is checked again on server; caller cannot supply a file path or URL.
 const save=await dialog.showSaveDialog(win,{defaultPath:'FaroCheck-'+review+'.'+format,filters:[{name:format.toUpperCase(),extensions:[format]}]});
 if(save.canceled||!save.filePath)return false;
 if(path.extname(save.filePath).toLowerCase()!=='.'+format)throw Error('invalid_input');
 const link=await api('/functions/v1/report-download',{body:{reviewId:review,format},access:token()});
 const url=safeReportUrl(link?.url,config.origin);if(!url)throw Error('download_failed');
 const r=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
 if(!r.ok){await r.body?.cancel();throw Error('download_failed')}
 const bytes=await readBounded(r,20*1024*1024),signature=format==='pdf'?[37,80,68,70,45]:[80,75,3,4];
 if(!signature.every((b,i)=>bytes[i]===b))throw Error('download_failed');
 // Never silently replace an existing file. A failed write is removed only if this process created it.
 let fd;
 try{fd=await fs.open(save.filePath,'wx',0o600);await fd.writeFile(bytes);await fd.sync();await fd.close();fd=null;}
 catch(e){if(fd){try{await fd.close()}catch{}try{await fs.unlink(save.filePath)}catch{}}throw Error(e.code==='EEXIST'?'file_exists':'download_failed')}
 return true;
});
function createWindow(){
 win=new BrowserWindow({width:1140,height:800,minWidth:740,minHeight:540,show:false,backgroundColor:'#f5f8fc',webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,devTools:!app.isPackaged}});
 win.removeMenu();
 const ses=win.webContents.session;
 ses.setPermissionRequestHandler((_wc,_p,cb)=>cb(false));ses.setPermissionCheckHandler(()=>false);
 win.webContents.on('will-navigate',(e,url)=>{if(url!==pageUrl)e.preventDefault()});
 win.webContents.on('will-redirect',(e)=>e.preventDefault());
 win.webContents.on('will-attach-webview',e=>e.preventDefault());
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('render-process-gone',()=>{clear();if(!win.isDestroyed())win.close()});
 win.once('ready-to-show',()=>win.show());win.on('closed',()=>{clear();win=null});
 win.loadFile(page).catch(()=>app.quit());
}
if(!app.requestSingleInstanceLock())app.quit();else{app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});app.whenReady().then(createWindow)}
app.on('window-all-closed',()=>app.quit());app.on('before-quit',clear);
