import {config} from './config.js';
const $=id=>document.getElementById(id);
let client=null, signup=false, demo=false, session=null, balances=[], refreshVersion=0;
const notice=(id,msg)=>{$(id).textContent=msg};
const configured=Boolean(config.supabaseUrl&&config.supabaseAnonKey);
async function init(){
 if(!configured)return;
 try{
  const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
  client=createClient(config.supabaseUrl,config.supabaseAnonKey);
  const {data,error}=await client.auth.getSession();if(error)throw error;
  if(data.session)await showSession(data.session);
  client.auth.onAuthStateChange((event,next)=>{setTimeout(()=>{if(next&&!demo)showSession(next);else if(!next&&!demo)showPublic()},0)});
 }catch(e){notice('authnotice','No se pudo conectar al servicio de acceso. Intenta más tarde.')}
}
function openAuth(){notice('authnotice',client?'':'Acceso real pendiente de configuración. Puedes explorar la demostración sin introducir datos.');$('submit').disabled=!client;$('email').disabled=!client;$('password').disabled=!client;$('name').disabled=!client;document.querySelectorAll('[data-provider]').forEach(b=>b.disabled=!client||!config[b.dataset.provider+'Enabled']);$('auth').showModal()}
function showPublic(){refreshVersion++;session=null;demo=false;$('public').hidden=false;$('dashboard').hidden=true;$('login').hidden=false;balances=[];$('history').replaceChildren();$('account').replaceChildren()}
function showDashboard(){if($('auth').open)$('auth').close();$('public').hidden=true;$('dashboard').hidden=false;$('login').hidden=true;window.scrollTo(0,0)}
function setAccounts(rows){balances=rows;$('account').replaceChildren(...rows.map(r=>{const o=document.createElement('option');o.value=r.account_id;o.textContent=r.name;return o}));renderBalance()}
function renderBalance(){const r=balances.find(x=>x.account_id===$('account').value);for(const [id,key] of [['allocated','allocated'],['used','used'],['remaining','available']])$(id).textContent=r?String(r[key]):'—';$('expiry').textContent=r?.next_expiry?'Próximo vencimiento: '+new Date(r.next_expiry).toLocaleDateString('es-EC',{timeZone:'America/Guayaquil'}):''}
async function showSession(s){if(demo)return;session=s;$('identity').textContent=s.user.email||'Cuenta FaroCheck';showDashboard();await refresh()}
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
 }catch(e){if(v===refreshVersion){setAccounts([]);$('history').replaceChildren();notice('dashnotice','No se pudo consultar el saldo central. No se puede iniciar una revisión.')}}
}
async function history(v=refreshVersion){
 if(demo||!session||!client)return;
 const account=$('account').value;if(!account){$('history').replaceChildren();return}
 const {data,error}=await client.from('reviews').select('id,status,created_at').eq('account_id',account).order('created_at',{ascending:false}).limit(30);
 if(v!==refreshVersion||account!==$('account').value)return;
 $('history').replaceChildren();if(error){$('history').textContent='Historial no disponible.';return}
 if(!data.length){$('history').textContent='Todavía no hay revisiones.';return}
 for(const row of data){const p=document.createElement('p');p.textContent=new Date(row.created_at).toLocaleString('es-EC')+' · '+row.status+' · '+row.id;$('history').append(p)}
}
$('login').onclick=openAuth;document.querySelectorAll('[data-access]').forEach(b=>b.onclick=openAuth);
$('close').onclick=()=>$('auth').close();
$('toggle').onclick=()=>{signup=!signup;$('authtitle').textContent=signup?'Crear cuenta':'Iniciar sesión';$('submit').textContent=signup?'Registrarme':'Ingresar';$('toggle').textContent=signup?'Ya tengo cuenta':'Crear cuenta';$('namefield').hidden=!signup;$('name').required=signup;$('password').autocomplete=signup?'new-password':'current-password'};
$('authform').onsubmit=async e=>{e.preventDefault();if(!client)return;$('submit').disabled=true;notice('authnotice','Procesando...');try{
 const email=$('email').value.trim(),password=$('password').value;
 const result=signup?await client.auth.signUp({email,password,options:{data:{display_name:$('name').value.trim()},emailRedirectTo:new URL('./',location.href).href.split('?')[0].split('#')[0]}}):await client.auth.signInWithPassword({email,password});
 if(result.error)throw result.error;$('password').value='';if(result.data.session)await showSession(result.data.session);else notice('authnotice','Consulta tu correo para confirmar la cuenta.');
 }catch(e){notice('authnotice','No se pudo completar el acceso. Verifica tus datos o intenta más tarde.')}finally{$('submit').disabled=!client}};
document.querySelectorAll('[data-provider]').forEach(b=>b.onclick=async()=>{if(!client||!config[b.dataset.provider+'Enabled'])return;const {error}=await client.auth.signInWithOAuth({provider:b.dataset.provider,options:{redirectTo:new URL('./',location.href).href.split('?')[0].split('#')[0]}});if(error)notice('authnotice','No se pudo iniciar el acceso externo.')});
$('demo').onclick=()=>{demo=true;session=null;refreshVersion++;$('identity').textContent='Demostración · datos ficticios';setAccounts([{account_id:'demo-personal',name:'Individual · gratuito (ejemplo)',allocated:2,used:0,available:2},{account_id:'demo-org',name:'Institución · licencia semestral (ejemplo)',allocated:1000,used:312,available:688}]);notice('dashnotice','Demostración visual: saldos ficticios, sin acceso a cuentas reales ni análisis.');$('history').textContent='No se han realizado análisis reales.';showDashboard()};
$('logout').onclick=async()=>{if(!demo&&client){const {error}=await client.auth.signOut();if(error){notice('dashnotice','No se pudo cerrar sesión. Intenta nuevamente.');return}}showPublic()};
$('account').onchange=()=>{renderBalance();history()};$('refresh').onclick=refresh;
setInterval(()=>{if(session&&!demo&&!document.hidden)refresh()},30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session&&!demo)refresh()});
init();