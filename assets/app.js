import {config} from './config.js';
import {authMode,validateAuthInput,callbackInfo,redirectURL} from './auth-flow.js';
import {createLocalizer} from './i18n.js';
import {pageHistory,validVerificationCode,safeDownloadUrl} from './dashboard.js';
import {createInstitutionService} from './institution.js';
const $=id=>document.getElementById(id);
const locale=createLocalizer(document,window), t=key=>locale.t(key);
let historyRows=null, historyMessage='', page=0, hasNext=false, historyVersion=0, downloadBusy=false;
let client=null, mode='signin', demo=false, session=null, balances=[], refreshVersion=0, busy=false, recovering=false, recoveryUser=null, ready=false, initializing=true;
const notice=(id,msg)=>{$(id).dataset.message=msg;$(id).textContent=t(msg)};
const configured=Boolean(config.supabaseUrl&&config.supabaseAnonKey);
const fields={name:['namefield','name'],email:['emailfield','email'],password:['passwordfield','password'],confirm:['confirmfield','confirm']};
const callback=callbackInfo(location.href);
function cleanCallback(){if(callback.code||callback.recovery||callback.error||callback.legacyToken)window.history.replaceState(null,'',redirectURL(location.href));}
function updateForm(){
 const r=authMode(mode);$('authtitle').textContent=t(r.title);$('submit').textContent=t(r.submit);
 for(const [key,[wrap,input]] of Object.entries(fields)){$(wrap).hidden=!r[key];$(input).disabled=!ready||busy||!r[key];$(input).required=!!r[key];}
 $('password').autocomplete=mode==='signin'?'current-password':'new-password';$('password').minLength=r.confirm?12:0;
 $('passwordhint').hidden=!r.confirm;$('social').hidden=!r.social;
 document.querySelectorAll('[data-provider]').forEach(b=>b.disabled=!ready||busy||!r.social||!config[b.dataset.provider+'Enabled']);
 $('toggle').hidden=!r.toggle;$('toggle').textContent=t(r.toggle);$('toggle').disabled=busy;
 $('forgot').hidden=mode!=='signin';$('resend').hidden=!['signin','signup'].includes(mode);
 $('forgot').disabled=busy||!ready;$('resend').disabled=busy||!ready;
 $('demo').hidden=!['signin','signup'].includes(mode);$('demo').disabled=busy||initializing&&configured;$('demohint').hidden=$('demo').hidden;
 $('close').disabled=busy||recovering;$('submit').disabled=!ready||busy||(mode==='reset'&&!recoveryUser);
}
function setMode(next){mode=next;$('password').value='';$('confirm').value='';notice('authnotice','');updateForm()}
function openAuth(next='signin'){if(recovering)next='reset';setMode(next);if(!ready)notice('authnotice',configured?'El servicio de acceso no está disponible todavía.':'Acceso real pendiente de configuración. Puedes explorar la demostración sin introducir datos.');if(!$('auth').open)$('auth').showModal()}
async function init(){
 if(!configured){initializing=false;updateForm();return}
 try{
  const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
  client=createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{flowType:'pkce',detectSessionInUrl:false,persistSession:true,autoRefreshToken:true}});
  ready=true;
  client.auth.onAuthStateChange((event,next)=>{if(initializing)return;setTimeout(async()=>{if(demo||recovering)return;if(!next){showPublic();return}if(event==='SIGNED_IN'||event==='TOKEN_REFRESHED')await showSession(next)},0)});
  if(callback.error||callback.legacyToken){cleanCallback();openAuth();notice('authnotice','El enlace de acceso no es válido o ha caducado. Solicita uno nuevo.');return}
  if(callback.code){
   const {data,error}=await client.auth.exchangeCodeForSession(callback.code);cleanCallback();
   if(error||!data.session){openAuth();notice('authnotice','No se pudo confirmar el enlace. Solicita uno nuevo y ábrelo en el navegador donde lo solicitaste.');return}
   if(callback.recovery||data.redirectType==='PASSWORD_RECOVERY'||data.redirectType==='recovery'){
    recovering=true;recoveryUser=data.session.user.id;openAuth('reset');notice('authnotice','Establece tu nueva contraseña.');return;
   }
   await showSession(data.session);return;
  }
  if(callback.recovery){cleanCallback();openAuth('forgot');notice('authnotice','Solicita un nuevo enlace de recuperación.');return}
  const {data,error}=await client.auth.getSession();if(error)throw error;
  if(data.session)await showSession(data.session);
 }catch(e){ready=false;client=null;notice('authnotice','No se pudo conectar al servicio de acceso. Intenta más tarde.')}
 finally{initializing=false;updateForm()}
}
function showPublic(){resetInstitution();refreshVersion++;historyVersion++;page=0;hasNext=false;$('historyfilter').value='all';$('verifycode').value='';notice('verifynotice','');notice('downloadnotice','');$('verifycode').disabled=true;$('verifybutton').disabled=true;session=null;demo=false;$('profile').hidden=true;$('public').hidden=false;$('dashboard').hidden=true;$('navlinks').hidden=false;$('skip').href='#public';$('login').hidden=false;balances=[];historyRows=null;historyMessage='';$('history').replaceChildren();$('account').replaceChildren()}
function showDashboard(){if($('auth').open)$('auth').close();$('public').hidden=true;$('dashboard').hidden=false;$('navlinks').hidden=true;$('skip').href='#dashboard';$('login').hidden=true;window.scrollTo(0,0)}
function setAccounts(rows){balances=rows;$('account').replaceChildren(...rows.map(r=>{const o=document.createElement('option');o.value=r.account_id;o.textContent=demo?t(r.name):r.name;return o}));renderBalance()}
function renderBalance(){const r=balances.find(x=>x.account_id===$('account').value);$('reserved').textContent=r&&[r.allocated,r.used,r.available].every(x=>Number.isSafeInteger(Number(x)))?String(Math.max(0,Number(r.allocated)-Number(r.used)-Number(r.available))):'—';for(const [id,key] of [['allocated','allocated'],['used','used'],['remaining','available']])$(id).textContent=r?String(r[key]):'—';$('expiry').textContent=r?.next_expiry?t('Próximo vencimiento:')+' '+new Date(r.next_expiry).toLocaleDateString(locale.language,{timeZone:'America/Guayaquil'}):''}
async function showSession(s){if(demo||recovering||!s?.user?.id)return;if(!s.user.email_confirmed_at){showPublic();openAuth();notice('authnotice','Acceso pendiente de confirmación de correo.');return}if(session?.user?.id!==s.user.id){resetInstitution();historyVersion++;page=0;historyRows=null;historyMessage='';hasNext=false;balances=[];$('account').replaceChildren();$('history').replaceChildren();$('verifycode').value='';notice('verifynotice','');notice('downloadnotice','')}session=s;$('verifycode').disabled=false;$('verifybutton').disabled=false;$('profile').hidden=false;$('identity').textContent=s.user.email||t('Cuenta FaroCheck');showDashboard();await refresh()}
async function refresh(){
 if(demo)return;
 if(!client||!session)return;
 const v=++refreshVersion;
 notice('dashnotice','Consultando saldo central...');
 try{
 const {data,error}=await client.rpc('my_balances');if(error)throw error;if(v!==refreshVersion)return;
 const old=$('account').value;setAccounts(data||[]);if(balances.some(r=>r.account_id===old)){$('account').value=old;renderBalance()}else{page=0;historyVersion++;historyRows=null;hasNext=false;renderHistory()}
 notice('dashnotice','Saldo obtenido del servidor. El análisis real todavía no está habilitado.');
 await history(v);if(!institutionData||old!==$('account').value||!$('institutioncontent').querySelector('form'))await loadInstitution();
 }catch(e){if(v===refreshVersion){resetInstitution();setAccounts([]);historyRows=null;historyMessage='';$('history').replaceChildren();notice('dashnotice','No se pudo consultar el saldo central. No se puede iniciar una revisión.')}}
}
const statusLabel={reserved:'En proceso',completed:'Completadas',failed:'Fallidas',expired:'Reserva vencida'};
function demoHistory(){const isOrg=$('account').value==='demo-org';return (isOrg?[['33333333-3333-4333-8333-333333333333','completed','2026-11-24T14:00:00Z',18,32],['44444444-4444-4444-8444-444444444444','failed','2026-11-23T14:00:00Z',null,null]]:[]).map(([id,status,created_at,similarity_percent,ai_percent])=>({id,status,created_at,similarity_percent,ai_percent,pdf_available:false,xlsx_available:false}));}
async function history(v=refreshVersion){
 const request=++historyVersion,account=$('account').value,filter=$('historyfilter').value,requestedPage=page,user=session?.user?.id;
 historyRows=null;hasNext=false;historyMessage='Consultando historial...';renderHistory();
 if(!account){historyMessage='No hay revisiones para este filtro.';renderHistory();return}
 if(demo){historyRows=demoHistory().filter(r=>filter==='all'||r.status===filter);historyMessage=historyRows.length?'':'No hay revisiones para este filtro.';renderHistory();return}
 if(!session||!client){historyMessage='Historial no disponible.';renderHistory();return}
 try{
 const {data,error}=await client.rpc('fc_my_review_history',{p_account:account,p_status:filter,p_offset:requestedPage*20});if(error)throw error;
 if(request!==historyVersion||v!==refreshVersion||account!==$('account').value||user!==session?.user?.id||demo)return;
 const result=pageHistory(data);historyRows=result.rows;hasNext=result.hasNext;historyMessage=historyRows.length?'':'No hay revisiones para este filtro.';renderHistory();
 }catch{if(request===historyVersion&&v===refreshVersion){historyRows=null;historyMessage='Historial no disponible.';renderHistory()}}
}
function renderHistory(){
 $('history').replaceChildren();$('pagenum').textContent=String(page+1);$('prevpage').disabled=page===0||demo;$('nextpage').disabled=!hasNext||demo;
 if(historyMessage){$('history').textContent=t(historyMessage);return}
 for(const r of historyRows||[]){
  const card=document.createElement('article');card.className='review-row';const meta=document.createElement('div'),label=document.createElement('strong'),date=document.createElement('small'),id=document.createElement('small');
  label.textContent=t(statusLabel[r.status]);label.className='review-status status-'+r.status;date.textContent=new Date(r.created_at).toLocaleString(locale.language);id.textContent=r.id;meta.append(label,date,id);
  const scores=document.createElement('div');scores.className='review-scores';for(const [name,value] of [['Similitud textual',r.similarity_percent],['Estimación de IA',r.ai_percent]]){const a=document.createElement('div'),b=document.createElement('small'),c=document.createElement('strong');b.textContent=t(name);c.textContent=value===null?'—':new Intl.NumberFormat(locale.language,{maximumFractionDigits:2}).format(value)+'%';a.append(b,c);scores.append(a)}
  const actions=document.createElement('div');actions.className='review-downloads';for(const [format,available,key] of [['pdf',r.pdf_available,'Descargar PDF'],['xlsx',r.xlsx_available,'Descargar Excel']]){const b=document.createElement('button');b.className='outline';b.textContent=t(key);b.disabled=demo||downloadBusy||!config.reportDownloadsEnabled||!available||r.status!=='completed';b.onclick=()=>downloadReport(r.id,format);actions.append(b)}card.append(meta,scores,actions);$('history').append(card);
 }
}
async function downloadReport(id,format){
 if(demo||!client||!session||downloadBusy||!config.reportDownloadsEnabled||!['pdf','xlsx'].includes(format))return;
 const row=historyRows?.find(r=>r.id===id);if(!row||row.status!=='completed'||!row[format+'_available'])return;
 const user=session.user.id,account=$('account').value;downloadBusy=true;renderHistory();notice('downloadnotice','');
 try{
 const {data,error}=await client.functions.invoke('report-download',{body:{reviewId:id,format}});if(error)throw error;
 const url=safeDownloadUrl(data?.url,config.supabaseUrl);if(!url)throw Error('invalid link');
 if(!demo&&session?.user?.id===user&&$('account').value===account){const a=document.createElement('a');a.href=url;a.rel='noreferrer';a.referrerPolicy='no-referrer';document.body.append(a);a.click();a.remove()}
 }catch{if(session?.user?.id===user&&!demo)notice('downloadnotice','No se pudo descargar el informe.')}
 finally{downloadBusy=false;renderHistory()}
}
$('verifyform').onsubmit=async e=>{
 e.preventDefault();if(demo||!client||!session)return;const code=$('verifycode').value.trim(),user=session.user.id;if(!validVerificationCode(code)){notice('verifynotice','Código no válido.');return}
 $('verifybutton').disabled=true;try{const {data,error}=await client.rpc('fc_verify_report_code',{p_code:code});if(!demo&&session?.user?.id===user)notice('verifynotice',!error&&data===true?'Informe verificado.':'No se pudo verificar el informe con esta cuenta.')}catch{if(!demo&&session?.user?.id===user)notice('verifynotice','No se pudo verificar el informe con esta cuenta.')}finally{if(!demo&&session?.user?.id===user)$('verifybutton').disabled=false}
};
$('historyfilter').onchange=()=>{page=0;history()};
$('prevpage').onclick=()=>{if(page>0){page--;history()}};
$('nextpage').onclick=()=>{if(hasNext){page++;history()}};

let institutionVersion=0,institutionData=null,institutionBusy=false;
function resetInstitution(){institutionVersion++;institutionData=null;$('institutionpanel').hidden=true;$('institutioncontent').replaceChildren();$('inviteacceptpanel').hidden=true;$('inviteacceptcode').value='';notice('inviteacceptnotice','')}
async function loadInstitution(){
 const version=++institutionVersion,account=$('account').value,user=session?.user?.id;
 institutionData=null;$('institutioncontent').replaceChildren();$('institutionpanel').hidden=true;$('inviteacceptpanel').hidden=demo||!user;
 if(demo){if(account==='demo-org'){institutionData={name:t('Institución · licencia semestral (ejemplo)'),role:'admin',owner:true,can_manage:false,licenses:[{term_months:6,starts_at:'2026-09-01T05:00:00Z',ends_at:'2027-03-01T05:00:00Z',status:'active'}],usage:[{user_id:'demo1',name:'Docente 1',role:'reviewer',completed:200,reserved:0,failed:3},{user_id:'demo2',name:'Docente 2',role:'reviewer',completed:112,reserved:0,failed:1}],more_usage:false};renderInstitution()}return}
 if(!client||!user||!account)return;
 try{const data=await createInstitutionService((n,a)=>client.rpc(n,a)).overview(account);if(version!==institutionVersion||user!==session?.user?.id||account!==$('account').value||demo)return;institutionData=data;renderInstitution()}
 catch{if(version===institutionVersion&&user===session?.user?.id&&!demo){$('institutionpanel').hidden=false;$('institutioncontent').textContent=t('No se pudo consultar la institución.')}}
}
function renderInstitution(){
 const root=$('institutioncontent');root.replaceChildren();$('institutionpanel').hidden=!institutionData;if(!institutionData)return;
 const data=institutionData;
 const add=(parent,tag,label)=>{const e=document.createElement(tag);e.textContent=label;parent.append(e);return e};
 add(root,'h3',t('Licencias y equipo'));
 if(!data.licenses.length)add(root,'p',t('Sin licencia confirmada.'));
 const statuses={active:'Licencia activa',scheduled:'Licencia programada',expired:'Licencia vencida',revoked:'Licencia revocada'};
 for(const l of data.licenses){add(root,'p',t(statuses[l.status])+' · '+t(l.term_months===6?'6 meses':'12 meses')+' · '+new Date(l.starts_at).toLocaleDateString(locale.language)+' – '+new Date(l.ends_at).toLocaleDateString(locale.language))}
 if(data.role!=='admin')return;
 add(root,'h3',t('Consumo histórico por usuario'));
 const roles={admin:'Administrador',reviewer:'Docente',former:'Exmiembro'};
 for(const u of data.usage.slice(0,100)){
 const row=document.createElement('article');row.className='institution-member';root.append(row);
 add(row,'strong',u.name+' · '+t(roles[u.role]));add(row,'p',t('Consumidas')+': '+u.completed+' · '+t('Revisiones reservadas')+': '+u.reserved+' · '+t('Fallidas')+': '+u.failed);
 if(!demo&&data.can_manage&&u.role!=='former'&&u.user_id!==session?.user?.id&&(u.role!=='admin'||data.owner)){
 const button=add(row,'button',t('Revocar acceso'));button.className='outline';button.disabled=institutionBusy;button.onclick=async()=>{if(institutionBusy||!window.confirm(t('¿Revocar el acceso de este usuario?')))return;const account=$('account').value,user=session?.user?.id;institutionBusy=true;button.disabled=true;try{await createInstitutionService((n,a)=>client.rpc(n,a)).remove(account,u.user_id);if(user===session?.user?.id&&account===$('account').value){await loadInstitution();notice('dashnotice','Acceso revocado.')}}catch{if(user===session?.user?.id)notice('dashnotice','No se pudo revocar el acceso.')}finally{institutionBusy=false;button.disabled=false}};
 }
 }
 if(data.more_usage)add(root,'small',t('Primeros 100 usuarios; listado completo pendiente.'));
 if(demo)return;
 if(!data.can_manage){add(root,'p',t('Se requiere autenticación multifactor para gestionar el equipo.'));return}
 const form=document.createElement('form');form.className='verify-form';root.append(form);
 const label=add(form,'label',t('Invitar docente')),email=document.createElement('input');email.type='email';email.maxLength=254;email.required=true;email.autocomplete='off';label.append(email);
 const btn=add(form,'button',t('Generar invitación'));btn.type='submit';btn.disabled=institutionBusy;
 const output=add(form,'p','');output.className='notice';output.setAttribute('role','status');
 form.onsubmit=async e=>{e.preventDefault();if(institutionBusy||demo||!session)return;const account=$('account').value,user=session.user.id;institutionBusy=true;btn.disabled=true;output.textContent='';try{const code=await createInstitutionService((n,a)=>client.rpc(n,a)).invite(account,email.value,'reviewer');if(user===session?.user?.id&&account===$('account').value&&!demo&&form.isConnected){output.textContent=t('Comparte el código de forma privada con el destinatario. Caduca en 48 horas.')+' '+code;email.value=''}}catch{if(form.isConnected)output.textContent=t('No se pudo generar la invitación.')}finally{institutionBusy=false;btn.disabled=false}};
}
$('inviteacceptform').onsubmit=async e=>{e.preventDefault();if(demo||!session||!client||institutionBusy)return;const user=session.user.id;institutionBusy=true;try{await createInstitutionService((n,a)=>client.rpc(n,a)).accept($('inviteacceptcode').value);if(user===session?.user?.id&&!demo){$('inviteacceptcode').value='';notice('inviteacceptnotice','Invitación aceptada.');await refresh()}}catch{if(user===session?.user?.id&&!demo)notice('inviteacceptnotice','Invitación no válida o no disponible.')}finally{institutionBusy=false}};

function changeLanguage(){if(!locale.set($('language').value))return;updateForm();for(const id of ['authnotice','dashnotice','verifynotice','downloadnotice','inviteacceptnotice'])notice(id,$(id).dataset.message||'');const old=$('account').value;setAccounts(balances);if(balances.some(r=>r.account_id===old)){$('account').value=old;renderBalance()}if(demo)$('identity').textContent=t('Demostración · datos ficticios');else if(session)$('identity').textContent=session.user.email||t('Cuenta FaroCheck');renderHistory();renderInstitution()}
$('language').onchange=changeLanguage;
$('login').onclick=()=>openAuth('signin');
document.querySelectorAll('[data-access]').forEach(b=>b.onclick=()=>openAuth(b.dataset.access==='signup'?'signup':'signin'));
$('close').onclick=()=>{if(!busy&&!recovering){$('password').value='';$('confirm').value='';$('auth').close()}};
$('auth').addEventListener('cancel',e=>{if(busy||recovering)e.preventDefault();else{$('password').value='';$('confirm').value=''}});
$('toggle').onclick=()=>setMode(mode==='signin'?'signup':'signin');
$('forgot').onclick=()=>setMode('forgot');
$('profile').onclick=()=>{if(!session||demo)return;openAuth('profile');$('name').value=session.user.user_metadata?.display_name||''};
$('resend').onclick=async()=>{if(!client||busy||!['signin','signup'].includes(mode))return;const email=$('email').value.trim();if(!email||!$('email').checkValidity()){notice('authnotice','Escribe tu correo electrónico.');return}busy=true;updateForm();try{await client.auth.resend({type:'signup',email,options:{emailRedirectTo:redirectURL(location.href)}})}catch{}finally{notice('authnotice','Si corresponde, recibirás un nuevo correo de confirmación. Revisa también el correo no deseado.');busy=false;updateForm()}};
$('authform').onsubmit=async e=>{
 e.preventDefault();if(!client||busy)return;
 const active=mode, values={name:$('name').value.trim(),email:$('email').value.trim(),password:$('password').value,confirm:$('confirm').value};
 const invalid=validateAuthInput(active,values);if(invalid){notice('authnotice',invalid);return}
 busy=true;updateForm();notice('authnotice','Procesando...');
 try{
  if(active==='forgot'){await client.auth.resetPasswordForEmail(values.email,{redirectTo:redirectURL(location.href,true)});notice('authnotice','Si existe una cuenta, recibirás instrucciones por correo.');return}
  if(active==='reset'){
   const {data:current,error:check}=await client.auth.getUser();if(check||!recovering||current.user?.id!==recoveryUser)throw Error('invalid recovery');
   const {error}=await client.auth.updateUser({password:values.password});if(error)throw error;
   const {error:out}=await client.auth.signOut({scope:'global'});
   recovering=false;recoveryUser=null;showPublic();setMode('signin');notice('authnotice',out?'Contraseña actualizada. No se pudo confirmar el cierre de todas las sesiones.':'Contraseña actualizada. Inicia sesión nuevamente.');return;
  }
  if(active==='profile'){
   if(!session||demo)throw Error('not authenticated');const {data,error}=await client.auth.updateUser({data:{display_name:values.name}});if(error)throw error;
   if(data.user)session={...session,user:data.user};$('auth').close();return;
  }
  const result=active==='signup'?await client.auth.signUp({email:values.email,password:values.password,options:{data:{display_name:values.name},emailRedirectTo:redirectURL(location.href)}}):await client.auth.signInWithPassword({email:values.email,password:values.password});
  if(result.error)throw result.error;
  if(result.data.session)await showSession(result.data.session);else notice('authnotice','Consulta tu correo para confirmar la cuenta.');
 }catch(e){notice('authnotice',active==='forgot'?'Si existe una cuenta, recibirás instrucciones por correo.':'No se pudo completar la operación. Verifica tus datos o intenta más tarde.')}
 finally{$('password').value='';$('confirm').value='';busy=false;updateForm()}
};
document.querySelectorAll('[data-provider]').forEach(b=>b.onclick=async()=>{const provider=b.dataset.provider;if(!client||busy||!['google','facebook'].includes(provider)||!config[provider+'Enabled'])return;busy=true;updateForm();try{const {error}=await client.auth.signInWithOAuth({provider,options:{redirectTo:redirectURL(location.href)}});if(error)throw error}catch{notice('authnotice','No se pudo iniciar el acceso externo.')}finally{busy=false;updateForm()}});
function startDemo(){if(busy||recovering||(initializing&&configured))return;resetInstitution();$('password').value='';$('confirm').value='';$('profile').hidden=true;demo=true;session=null;refreshVersion++;historyVersion++;page=0;$('historyfilter').value='all';$('verifycode').disabled=true;$('verifybutton').disabled=true;$('verifycode').value='';notice('verifynotice','');notice('downloadnotice','');$('identity').textContent=t('Demostración · datos ficticios');setAccounts([{account_id:'demo-personal',name:'Individual · gratuito (ejemplo)',allocated:2,used:0,available:2},{account_id:'demo-org',name:'Institución · licencia semestral (ejemplo)',allocated:1000,used:312,available:688}]);notice('dashnotice','Demostración visual: saldos ficticios, sin acceso a cuentas reales ni análisis.');historyRows=null;historyMessage='';showDashboard();history();loadInstitution()}
$('demo').onclick=startDemo;
document.querySelectorAll('[data-demo]').forEach(b=>b.onclick=startDemo);

$('logout').onclick=async()=>{if(!demo&&client){const {error}=await client.auth.signOut({scope:'local'});if(error){notice('dashnotice','No se pudo cerrar sesión. Intenta nuevamente.');return}}showPublic()};
$('account').onchange=()=>{page=0;notice('downloadnotice','');renderBalance();history();loadInstitution()};$('refresh').onclick=()=>demo?(history(),loadInstitution()):refresh();
setInterval(()=>{if(session&&!demo&&!document.hidden)refresh()},30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session&&!demo)refresh()});

locale.apply();updateForm();init();
