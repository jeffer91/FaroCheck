import {config} from './config.js';
import {authMode,validateAuthInput,callbackInfo,redirectURL} from './auth-flow.js';
import {createLocalizer} from './i18n.js';
const $=id=>document.getElementById(id);
const locale=createLocalizer(document,window), t=key=>locale.t(key);
let historyRows=null, historyMessage='';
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
function showPublic(){refreshVersion++;session=null;demo=false;$('profile').hidden=true;$('public').hidden=false;$('dashboard').hidden=true;$('navlinks').hidden=false;$('skip').href='#public';$('login').hidden=false;balances=[];historyRows=null;historyMessage='';$('history').replaceChildren();$('account').replaceChildren()}
function showDashboard(){if($('auth').open)$('auth').close();$('public').hidden=true;$('dashboard').hidden=false;$('navlinks').hidden=true;$('skip').href='#dashboard';$('login').hidden=true;window.scrollTo(0,0)}
function setAccounts(rows){balances=rows;$('account').replaceChildren(...rows.map(r=>{const o=document.createElement('option');o.value=r.account_id;o.textContent=demo?t(r.name):r.name;return o}));renderBalance()}
function renderBalance(){const r=balances.find(x=>x.account_id===$('account').value);for(const [id,key] of [['allocated','allocated'],['used','used'],['remaining','available']])$(id).textContent=r?String(r[key]):'—';$('expiry').textContent=r?.next_expiry?t('Próximo vencimiento:')+' '+new Date(r.next_expiry).toLocaleDateString(locale.language,{timeZone:'America/Guayaquil'}):''}
async function showSession(s){if(demo||recovering||!s?.user?.id)return;session=s;$('profile').hidden=false;$('identity').textContent=s.user.email||t('Cuenta FaroCheck');showDashboard();await refresh()}
async function refresh(){
 if(demo)return;
 if(!client||!session)return;
 const v=++refreshVersion;
 notice('dashnotice','Consultando saldo central...');
 try{
 const {data,error}=await client.rpc('my_balances');if(error)throw error;if(v!==refreshVersion)return;
 const old=$('account').value;setAccounts(data||[]);if(balances.some(r=>r.account_id===old)){$('account').value=old;renderBalance()}
 notice('dashnotice','Saldo obtenido del servidor. El análisis real todavía no está habilitado.');
 await history(v);
 }catch(e){if(v===refreshVersion){setAccounts([]);historyRows=null;historyMessage='';$('history').replaceChildren();notice('dashnotice','No se pudo consultar el saldo central. No se puede iniciar una revisión.')}}
}
async function history(v=refreshVersion){
 if(demo||!session||!client)return;
 const account=$('account').value;if(!account){historyRows=null;historyMessage='';$('history').replaceChildren();return}
 const {data,error}=await client.from('reviews').select('id,status,created_at').eq('account_id',account).order('created_at',{ascending:false}).limit(30);
 if(v!==refreshVersion||account!==$('account').value)return;
 historyRows=error?null:data;historyMessage=error?'Historial no disponible.':!data.length?'Todavía no hay revisiones.':'';renderHistory();
}

function renderHistory(){ $('history').replaceChildren();if(historyMessage){$('history').textContent=t(historyMessage);return}for(const row of historyRows||[]){const p=document.createElement('p');p.textContent=new Date(row.created_at).toLocaleString(locale.language)+' · '+t(row.status)+' · '+row.id;$('history').append(p)} }
function changeLanguage(){if(!locale.set($('language').value))return;updateForm();for(const id of ['authnotice','dashnotice'])notice(id,$(id).dataset.message||'');const old=$('account').value;setAccounts(balances);if(balances.some(r=>r.account_id===old)){$('account').value=old;renderBalance()}if(demo)$('identity').textContent=t('Demostración · datos ficticios');else if(session)$('identity').textContent=session.user.email||t('Cuenta FaroCheck');renderHistory()}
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
function startDemo(){if(busy||recovering||(initializing&&configured))return;$('password').value='';$('confirm').value='';$('profile').hidden=true;demo=true;session=null;refreshVersion++;$('identity').textContent=t('Demostración · datos ficticios');setAccounts([{account_id:'demo-personal',name:'Individual · gratuito (ejemplo)',allocated:2,used:0,available:2},{account_id:'demo-org',name:'Institución · licencia semestral (ejemplo)',allocated:1000,used:312,available:688}]);notice('dashnotice','Demostración visual: saldos ficticios, sin acceso a cuentas reales ni análisis.');historyRows=null;historyMessage='No se han realizado análisis reales.';renderHistory();showDashboard()}
$('demo').onclick=startDemo;
document.querySelectorAll('[data-demo]').forEach(b=>b.onclick=startDemo);

$('logout').onclick=async()=>{if(!demo&&client){const {error}=await client.auth.signOut({scope:'local'});if(error){notice('dashnotice','No se pudo cerrar sesión. Intenta nuevamente.');return}}showPublic()};
$('account').onchange=()=>{renderBalance();history()};$('refresh').onclick=refresh;
setInterval(()=>{if(session&&!demo&&!document.hidden)refresh()},30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session&&!demo)refresh()});

locale.apply();updateForm();init();
