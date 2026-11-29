import {config} from './config.js';
import {authMode,validateAuthInput,redirectURL} from './auth-flow.js';
import {createLocalizer} from './i18n.js';
import {validVerificationCode} from './dashboard.js';
const $=id=>document.getElementById(id);
const locale=createLocalizer(document,window), t=key=>locale.t(key);
let historyRows=null, historyMessage='', page=0, hasNext=false, historyVersion=0;
let backend=null, mode='signin', demo=false, session=null, balances=[], refreshVersion=0, busy=false, ready=false, initializing=true;
const notice=(id,msg)=>{$(id).dataset.message=msg;$(id).textContent=t(msg)};
const configured=config.firebase?.enabled===true;
const fields={name:['namefield','name'],email:['emailfield','email'],password:['passwordfield','password'],confirm:['confirmfield','confirm']};
function updateForm(){
 const r=authMode(mode);$('authtitle').textContent=t(r.title);$('submit').textContent=t(r.submit);
 for(const [key,[wrap,input]] of Object.entries(fields)){$(wrap).hidden=!r[key];$(input).disabled=!ready||busy||!r[key];$(input).required=!!r[key];}
 $('password').autocomplete=mode==='signin'?'current-password':'new-password';$('password').minLength=r.confirm?12:0;
 $('passwordhint').hidden=!r.confirm;$('social').hidden=!r.social;
 document.querySelectorAll('[data-provider]').forEach(b=>b.disabled=!ready||busy||!r.social||!config[b.dataset.provider+'Enabled']);
 $('toggle').hidden=!r.toggle;$('toggle').textContent=t(r.toggle);$('toggle').disabled=busy;
 $('forgot').hidden=mode!=='signin';$('resend').hidden=mode!=='signin';
 $('forgot').disabled=busy||!ready;$('resend').disabled=busy||!ready;
 $('demo').hidden=!['signin','signup'].includes(mode);$('demo').disabled=busy||initializing&&configured;$('demohint').hidden=$('demo').hidden;
 $('close').disabled=busy;$('submit').disabled=!ready||busy;
}
function setMode(next){mode=next;$('password').value='';$('confirm').value='';notice('authnotice','');updateForm()}
function openAuth(next='signin'){setMode(next);if(!ready)notice('authnotice',configured?'El servicio de acceso no está disponible todavía.':'Acceso real pendiente de configuración. Puedes explorar la demostración sin introducir datos.');if(!$('auth').open)$('auth').showModal()}
async function init(){
 if(!configured){initializing=false;updateForm();return}
 try{
  const {createBackend}=await import('./backend.js');
  backend=createBackend(config.firebase,{continueUrl:redirectURL(location.href)});
  if(!backend)throw Error('not configured');
  ready=true;
  await new Promise(resolve=>{let first=true;backend.onUser(async user=>{
   if(first){first=false;initializing=false;updateForm();resolve()}
   if(demo)return;
   if(!user){if(session)showPublic();return}
   if(!user.verified)return;
   await showSession({user});
  })});
 }catch(e){ready=false;backend=null;notice('authnotice','No se pudo conectar al servicio de acceso. Intenta más tarde.')}
 finally{initializing=false;updateForm()}
}
function showPublic(){resetInstitution();refreshVersion++;historyVersion++;page=0;hasNext=false;$('historyfilter').value='all';$('verifycode').value='';notice('verifynotice','');notice('downloadnotice','');$('verifycode').disabled=true;$('verifybutton').disabled=true;session=null;demo=false;$('profile').hidden=true;$('public').hidden=false;$('dashboard').hidden=true;$('navlinks').hidden=false;$('skip').href='#public';$('login').hidden=false;balances=[];historyRows=null;historyMessage='';$('history').replaceChildren();$('account').replaceChildren()}
function showDashboard(){if($('auth').open)$('auth').close();$('public').hidden=true;$('dashboard').hidden=false;$('navlinks').hidden=true;$('skip').href='#dashboard';$('login').hidden=true;window.scrollTo(0,0)}
function setAccounts(rows){balances=rows;$('account').replaceChildren(...rows.map(r=>{const o=document.createElement('option');o.value=r.account_id;o.textContent=demo?t(r.name):r.name;return o}));renderBalance()}
function renderBalance(){const r=balances.find(x=>x.account_id===$('account').value);$('reserved').textContent=r&&[r.allocated,r.used,r.available].every(x=>Number.isSafeInteger(Number(x)))?String(Math.max(0,Number(r.allocated)-Number(r.used)-Number(r.available))):'—';for(const [id,key] of [['allocated','allocated'],['used','used'],['remaining','available']])$(id).textContent=r?String(r[key]):'—';$('expiry').textContent=r?.next_expiry?t('Próximo vencimiento:')+' '+new Date(r.next_expiry).toLocaleDateString(locale.language,{timeZone:'America/Guayaquil'}):''}
async function showSession(s){if(demo||!s?.user?.id)return;if(!s.user.verified){showPublic();openAuth();notice('authnotice','Acceso pendiente de confirmación de correo.');return}if(session?.user?.id!==s.user.id){resetInstitution();historyVersion++;page=0;historyRows=null;historyMessage='';hasNext=false;balances=[];$('account').replaceChildren();$('history').replaceChildren();$('verifycode').value='';notice('verifynotice','');notice('downloadnotice','')}session=s;const canVerify=config.analysisEnabled===true;$('verifycode').disabled=!canVerify;$('verifybutton').disabled=!canVerify;if(!canVerify)notice('verifynotice','La verificación de informes se habilitará junto con el análisis.');$('profile').hidden=false;$('identity').textContent=s.user.displayName||s.user.email||t('Cuenta FaroCheck');showDashboard();await refresh()}
async function refresh(){
 if(demo)return;
 if(!backend||!session)return;
 const v=++refreshVersion;
 notice('dashnotice','Consultando saldo central...');
 try{
 const data=await backend.accounts();if(v!==refreshVersion)return;
 const old=$('account').value;setAccounts(data||[]);if(balances.some(r=>r.account_id===old)){$('account').value=old;renderBalance()}else{page=0;historyVersion++;historyRows=null;hasNext=false;renderHistory()}
 notice('dashnotice','Cuenta conectada. El análisis de documentos todavía no está habilitado.');
 await history(v);
 }catch(e){if(v===refreshVersion){resetInstitution();setAccounts([]);historyRows=null;historyMessage='';$('history').replaceChildren();notice('dashnotice','No se pudo consultar el saldo central. No se puede iniciar una revisión.')}}
}
const statusLabel={reserved:'En proceso',completed:'Completadas',failed:'Fallidas',expired:'Reserva vencida'};
function demoHistory(){const isOrg=$('account').value==='demo-org';return (isOrg?[['33333333-3333-4333-8333-333333333333','completed','2026-11-24T14:00:00Z',18,32],['44444444-4444-4444-8444-444444444444','failed','2026-11-23T14:00:00Z',null,null]]:[]).map(([id,status,created_at,similarity_percent,ai_percent])=>({id,status,created_at,similarity_percent,ai_percent,pdf_available:false,xlsx_available:false}));}
async function history(v=refreshVersion){
 const request=++historyVersion,account=$('account').value,filter=$('historyfilter').value,requestedPage=page,user=session?.user?.id;
 historyRows=null;hasNext=false;historyMessage='Consultando historial...';renderHistory();
 if(!account){historyMessage='No hay revisiones para este filtro.';renderHistory();return}
 if(demo){historyRows=demoHistory().filter(r=>filter==='all'||r.status===filter);historyMessage=historyRows.length?'':'No hay revisiones para este filtro.';renderHistory();return}
 if(!session||!backend){historyMessage='Historial no disponible.';renderHistory();return}
 try{
 const result=await backend.history(account,filter,requestedPage);
 if(request!==historyVersion||v!==refreshVersion||account!==$('account').value||user!==session?.user?.id||demo)return;
 historyRows=result.rows;hasNext=result.hasNext;historyMessage=historyRows.length?'':'No hay revisiones para este filtro.';renderHistory();
 }catch{if(request===historyVersion&&v===refreshVersion){historyRows=null;historyMessage='Historial no disponible.';renderHistory()}}
}
function renderHistory(){
 $('history').replaceChildren();$('pagenum').textContent=String(page+1);$('prevpage').disabled=page===0||demo;$('nextpage').disabled=!hasNext||demo;
 if(historyMessage){$('history').textContent=t(historyMessage);return}
 for(const r of historyRows||[]){
  const card=document.createElement('article');card.className='review-row';const meta=document.createElement('div'),label=document.createElement('strong'),date=document.createElement('small'),id=document.createElement('small');
  label.textContent=t(statusLabel[r.status]);label.className='review-status status-'+r.status;date.textContent=new Date(r.created_at).toLocaleString(locale.language);id.textContent=r.id;meta.append(label,date,id);
  const scores=document.createElement('div');scores.className='review-scores';for(const [name,value] of [['Similitud textual',r.similarity_percent],['Estimación de IA',r.ai_percent]]){const a=document.createElement('div'),b=document.createElement('small'),c=document.createElement('strong');b.textContent=t(name);c.textContent=value===null?'—':new Intl.NumberFormat(locale.language,{maximumFractionDigits:2}).format(value)+'%';a.append(b,c);scores.append(a)}
  const actions=document.createElement('div');actions.className='review-downloads';for(const [,available,key] of [['pdf',r.pdf_available,'Descargar PDF'],['xlsx',r.xlsx_available,'Descargar Excel']]){const b=document.createElement('button');b.className='outline';b.textContent=t(key);b.disabled=demo||!config.reportDownloadsEnabled||!available||r.status!=='completed';b.onclick=()=>notice('downloadnotice','Las descargas de informes requieren el servicio de análisis, todavía no habilitado.');actions.append(b)}card.append(meta,scores,actions);$('history').append(card);
 }
}
$('verifyform').onsubmit=e=>{
 e.preventDefault();if(demo||!session)return;const code=$('verifycode').value.trim();if(!validVerificationCode(code)){notice('verifynotice','Código no válido.');return}
 notice('verifynotice','La verificación de informes se habilitará junto con el análisis.');
};
$('historyfilter').onchange=()=>{page=0;history()};
$('prevpage').onclick=()=>{if(page>0){page--;history()}};
$('nextpage').onclick=()=>{if(hasNext){page++;history()}};

// Institution management needs a trusted server (licenses, invitations, revocation). Only the visual demo is shown for now.
let institutionVersion=0,institutionData=null;
function resetInstitution(){institutionVersion++;institutionData=null;$('institutionpanel').hidden=true;$('institutioncontent').replaceChildren();$('inviteacceptpanel').hidden=true;$('inviteacceptcode').value='';notice('inviteacceptnotice','')}
function loadInstitution(){
 institutionVersion++;const account=$('account').value;
 institutionData=null;$('institutioncontent').replaceChildren();$('institutionpanel').hidden=true;$('inviteacceptpanel').hidden=true;
 if(demo&&account==='demo-org'){institutionData={name:t('Institución · licencia semestral (ejemplo)'),role:'admin',licenses:[{term_months:6,starts_at:'2026-09-01T05:00:00Z',ends_at:'2027-03-01T05:00:00Z',status:'active'}],usage:[{user_id:'demo1',name:'Docente 1',role:'reviewer',completed:200,reserved:0,failed:3},{user_id:'demo2',name:'Docente 2',role:'reviewer',completed:112,reserved:0,failed:1}],more_usage:false};renderInstitution()}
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
 }
 if(data.more_usage)add(root,'small',t('Primeros 100 usuarios; listado completo pendiente.'));
}
$('inviteacceptform').onsubmit=e=>{e.preventDefault()};

function changeLanguage(){if(!locale.set($('language').value))return;updateForm();for(const id of ['authnotice','dashnotice','verifynotice','downloadnotice','inviteacceptnotice'])notice(id,$(id).dataset.message||'');const old=$('account').value;setAccounts(balances);if(balances.some(r=>r.account_id===old)){$('account').value=old;renderBalance()}if(demo)$('identity').textContent=t('Demostración · datos ficticios');else if(session)$('identity').textContent=session.user.displayName||session.user.email||t('Cuenta FaroCheck');renderHistory();renderInstitution()}
$('language').onchange=changeLanguage;
$('login').onclick=()=>openAuth('signin');
document.querySelectorAll('[data-access]').forEach(b=>b.onclick=()=>openAuth(b.dataset.access==='signup'?'signup':'signin'));
$('close').onclick=()=>{if(!busy){$('password').value='';$('confirm').value='';$('auth').close()}};
$('auth').addEventListener('cancel',e=>{if(busy)e.preventDefault();else{$('password').value='';$('confirm').value=''}});
$('toggle').onclick=()=>setMode(mode==='signin'?'signup':'signin');
$('forgot').onclick=()=>setMode('forgot');
$('profile').onclick=()=>{if(!session||demo)return;openAuth('profile');$('name').value=session.user.displayName||''};
$('resend').onclick=async()=>{if(!backend||busy||mode!=='signin')return;const email=$('email').value.trim(),password=$('password').value;if(!email||!$('email').checkValidity()||!password){notice('authnotice','Escribe tu correo y contraseña para reenviar la confirmación.');return}busy=true;updateForm();try{await backend.resend(email,password)}catch{}finally{$('password').value='';notice('authnotice','Si corresponde, recibirás un nuevo correo de confirmación. Revisa también el correo no deseado.');busy=false;updateForm()}};
$('authform').onsubmit=async e=>{
 e.preventDefault();if(!backend||busy)return;
 const active=mode, values={name:$('name').value.trim(),email:$('email').value.trim(),password:$('password').value,confirm:$('confirm').value};
 const invalid=validateAuthInput(active,values);if(invalid){notice('authnotice',invalid);return}
 busy=true;updateForm();notice('authnotice','Procesando...');
 try{
  if(active==='forgot'){try{await backend.reset(values.email)}catch{}notice('authnotice','Si existe una cuenta, recibirás instrucciones por correo.');return}
  if(active==='profile'){
   if(!session||demo)throw Error('not authenticated');const user=await backend.updateName(values.name);if(user)session={user};$('identity').textContent=session.user.displayName||session.user.email||t('Cuenta FaroCheck');$('auth').close();return;
  }
  if(active==='signup'){await backend.register(values.name,values.email,values.password);notice('authnotice','Consulta tu correo para confirmar la cuenta.');return}
  await backend.login(values.email,values.password);notice('authnotice','');
 }catch(e){notice('authnotice',e?.code==='unverified'?'Acceso pendiente de confirmación de correo.':e?.code==='auth/too-many-requests'?'Demasiados intentos. Espera unos minutos e intenta de nuevo.':'No se pudo completar la operación. Verifica tus datos o intenta más tarde.')}
 finally{$('password').value='';$('confirm').value='';busy=false;updateForm()}
};
document.querySelectorAll('[data-provider]').forEach(b=>b.onclick=async()=>{const provider=b.dataset.provider;if(!backend||busy||provider!=='google'||!config.googleEnabled)return;busy=true;updateForm();try{await backend.google()}catch(e){if(e?.code!=='auth/popup-closed-by-user'&&e?.code!=='auth/cancelled-popup-request')notice('authnotice','No se pudo iniciar el acceso externo.')}finally{busy=false;updateForm()}});
function startDemo(){if(busy||(initializing&&configured))return;resetInstitution();$('password').value='';$('confirm').value='';$('profile').hidden=true;demo=true;session=null;refreshVersion++;historyVersion++;page=0;$('historyfilter').value='all';$('verifycode').disabled=true;$('verifybutton').disabled=true;$('verifycode').value='';notice('verifynotice','');notice('downloadnotice','');$('identity').textContent=t('Demostración · datos ficticios');setAccounts([{account_id:'demo-personal',name:'Individual · gratuito (ejemplo)',allocated:2,used:0,available:2},{account_id:'demo-org',name:'Institución · licencia semestral (ejemplo)',allocated:1000,used:312,available:688}]);notice('dashnotice','Demostración visual: saldos ficticios, sin acceso a cuentas reales ni análisis.');historyRows=null;historyMessage='';showDashboard();history();loadInstitution()}
$('demo').onclick=startDemo;
document.querySelectorAll('[data-demo]').forEach(b=>b.onclick=startDemo);

$('logout').onclick=async()=>{if(!demo&&backend){try{await backend.logout()}catch{notice('dashnotice','No se pudo cerrar sesión. Intenta nuevamente.');return}}showPublic()};
$('account').onchange=()=>{page=0;notice('downloadnotice','');renderBalance();history();loadInstitution()};$('refresh').onclick=()=>demo?(history(),loadInstitution()):refresh();
setInterval(()=>{if(session&&!demo&&!document.hidden)refresh()},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session&&!demo)refresh()});

locale.apply();updateForm();init();
