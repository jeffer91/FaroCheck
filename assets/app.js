import {config} from './config.js';
import {createLocalizer} from './i18n.js';
import {validVerificationCode} from './dashboard.js';
// Public site: no accounts or authentication. The panel is a visual demo with fictional data.
const $=id=>document.getElementById(id);
const locale=createLocalizer(document,window), t=key=>locale.t(key);
let historyRows=null, historyMessage='', balances=[], demo=false, backendPromise=null, verifyBusy=false, lastReport=null;
const notice=(id,msg)=>{$(id).dataset.message=msg;$(id).textContent=t(msg)};
const configured=config.firebase?.enabled===true;
function getBackend(){
 if(!configured)return Promise.resolve(null);
 backendPromise??=import('./backend.js').then(m=>m.createBackend(config.firebase)).catch(()=>{backendPromise=null;return null});
 return backendPromise;
}

// Public report verification (Firestore collection `farocheck`, read-only).
function renderReport(){
 const box=$('verifyresult');box.replaceChildren();box.hidden=!lastReport;if(!lastReport)return;
 const r=lastReport,fmt=v=>v===null?'—':new Intl.NumberFormat(locale.language,{maximumFractionDigits:2}).format(v)+'%';
 const info=document.createElement('article'),h=document.createElement('h3'),p=document.createElement('p'),code=document.createElement('small');
 h.textContent=t(r.revoked?'Informe revocado':'Informe auténtico');p.textContent=(r.title?r.title+' · ':'')+(r.issuedAt?t('Emitido el')+' '+new Date(r.issuedAt).toLocaleDateString(locale.language,{timeZone:'America/Guayaquil'}):'');code.textContent=r.code;info.append(h,p,code);
 const scores=document.createElement('article');scores.className='review-scores';
 for(const [name,value] of [['Similitud textual',r.similarityPercent],['Estimación de IA',r.aiPercent]]){const a=document.createElement('div'),b=document.createElement('small'),c=document.createElement('strong');b.textContent=t(name);c.textContent=fmt(value);a.append(b,c);scores.append(a)}
 box.append(info,scores);
}
$('verifyform').onsubmit=async e=>{
 e.preventDefault();if(verifyBusy)return;
 const code=$('verifycode').value.trim();lastReport=null;renderReport();
 if(!validVerificationCode(code)){notice('verifynotice','Código no válido.');return}
 verifyBusy=true;$('verifybutton').disabled=true;notice('verifynotice','Verificando...');
 try{
  const backend=await getBackend();if(!backend)throw Error('unavailable');
  const report=await backend.verifyReport(code);
  if(!report){notice('verifynotice','No existe ningún informe con ese código.');return}
  lastReport=report;notice('verifynotice','');renderReport();
 }catch{notice('verifynotice','No se pudo verificar en este momento. Intenta más tarde.')}
 finally{verifyBusy=false;$('verifybutton').disabled=false}
};

// Demo panel
function showPublic(){demo=false;$('public').hidden=false;$('dashboard').hidden=true;$('navlinks').hidden=false;$('skip').href='#public';$('login').hidden=false;balances=[];historyRows=null;historyMessage='';$('history').replaceChildren();$('account').replaceChildren();notice('downloadnotice','');resetInstitution();window.scrollTo(0,0)}
function showDashboard(){$('public').hidden=true;$('dashboard').hidden=false;$('navlinks').hidden=true;$('skip').href='#dashboard';$('login').hidden=true;window.scrollTo(0,0)}
function setAccounts(rows){balances=rows;$('account').replaceChildren(...rows.map(r=>{const o=document.createElement('option');o.value=r.account_id;o.textContent=t(r.name);return o}));renderBalance()}
function renderBalance(){const r=balances.find(x=>x.account_id===$('account').value);$('reserved').textContent=r?String(Math.max(0,r.allocated-r.used-r.available)):'—';for(const [id,key] of [['allocated','allocated'],['used','used'],['remaining','available']])$(id).textContent=r?String(r[key]):'—';$('expiry').textContent=''}
const statusLabel={reserved:'En proceso',completed:'Completadas',failed:'Fallidas',expired:'Reserva vencida'};
function demoHistory(){const isOrg=$('account').value==='demo-org';return (isOrg?[['33333333-3333-4333-8333-333333333333','completed','2026-11-24T14:00:00Z',18,32],['44444444-4444-4444-8444-444444444444','failed','2026-11-23T14:00:00Z',null,null]]:[]).map(([id,status,created_at,similarity_percent,ai_percent])=>({id,status,created_at,similarity_percent,ai_percent}));}
function history(){
 if(!demo)return;const filter=$('historyfilter').value;
 historyRows=demoHistory().filter(r=>filter==='all'||r.status===filter);historyMessage=historyRows.length?'':'No hay revisiones para este filtro.';renderHistory();
}
function renderHistory(){
 $('history').replaceChildren();$('pagenum').textContent='1';$('prevpage').disabled=true;$('nextpage').disabled=true;
 if(historyMessage){$('history').textContent=t(historyMessage);return}
 for(const r of historyRows||[]){
  const card=document.createElement('article');card.className='review-row';const meta=document.createElement('div'),label=document.createElement('strong'),date=document.createElement('small'),id=document.createElement('small');
  label.textContent=t(statusLabel[r.status]);label.className='review-status status-'+r.status;date.textContent=new Date(r.created_at).toLocaleString(locale.language);id.textContent=r.id;meta.append(label,date,id);
  const scores=document.createElement('div');scores.className='review-scores';for(const [name,value] of [['Similitud textual',r.similarity_percent],['Estimación de IA',r.ai_percent]]){const a=document.createElement('div'),b=document.createElement('small'),c=document.createElement('strong');b.textContent=t(name);c.textContent=value===null?'—':new Intl.NumberFormat(locale.language,{maximumFractionDigits:2}).format(value)+'%';a.append(b,c);scores.append(a)}
  const actions=document.createElement('div');actions.className='review-downloads';for(const key of ['Descargar PDF','Descargar Excel']){const b=document.createElement('button');b.className='outline';b.textContent=t(key);b.disabled=true;actions.append(b)}card.append(meta,scores,actions);$('history').append(card);
 }
}
$('historyfilter').onchange=history;

let institutionData=null;
function resetInstitution(){institutionData=null;$('institutionpanel').hidden=true;$('institutioncontent').replaceChildren()}
function loadInstitution(){
 resetInstitution();
 if(demo&&$('account').value==='demo-org'){institutionData={role:'admin',licenses:[{term_months:6,starts_at:'2026-09-01T05:00:00Z',ends_at:'2027-03-01T05:00:00Z',status:'active'}],usage:[{name:'Docente 1',role:'reviewer',completed:200,reserved:0,failed:3},{name:'Docente 2',role:'reviewer',completed:112,reserved:0,failed:1}]};renderInstitution()}
}
function renderInstitution(){
 const root=$('institutioncontent');root.replaceChildren();$('institutionpanel').hidden=!institutionData;if(!institutionData)return;
 const data=institutionData,add=(parent,tag,label)=>{const e=document.createElement(tag);e.textContent=label;parent.append(e);return e};
 add(root,'h3',t('Licencias y equipo'));
 const statuses={active:'Licencia activa',scheduled:'Licencia programada',expired:'Licencia vencida',revoked:'Licencia revocada'};
 for(const l of data.licenses)add(root,'p',t(statuses[l.status])+' · '+t(l.term_months===6?'6 meses':'12 meses')+' · '+new Date(l.starts_at).toLocaleDateString(locale.language)+' – '+new Date(l.ends_at).toLocaleDateString(locale.language));
 add(root,'h3',t('Consumo histórico por usuario'));
 const roles={admin:'Administrador',reviewer:'Docente',former:'Exmiembro'};
 for(const u of data.usage){const row=document.createElement('article');row.className='institution-member';root.append(row);add(row,'strong',u.name+' · '+t(roles[u.role]));add(row,'p',t('Consumidas')+': '+u.completed+' · '+t('Revisiones reservadas')+': '+u.reserved+' · '+t('Fallidas')+': '+u.failed)}
}
function startDemo(){demo=true;$('historyfilter').value='all';notice('downloadnotice','');$('identity').textContent=t('Demostración · datos ficticios');setAccounts([{account_id:'demo-personal',name:'Individual · gratuito (ejemplo)',allocated:2,used:0,available:2},{account_id:'demo-org',name:'Institución · licencia semestral (ejemplo)',allocated:1000,used:312,available:688}]);notice('dashnotice','Demostración visual: saldos ficticios, sin acceso a cuentas reales ni análisis.');showDashboard();history();loadInstitution()}
document.querySelectorAll('[data-demo]').forEach(b=>b.onclick=startDemo);
$('logout').onclick=showPublic;
$('account').onchange=()=>{renderBalance();history();loadInstitution()};$('refresh').onclick=()=>{history();loadInstitution()};

function changeLanguage(){if(!locale.set($('language').value))return;for(const id of ['dashnotice','verifynotice','downloadnotice'])notice(id,$(id).dataset.message||'');const old=$('account').value;setAccounts(balances);if(balances.some(r=>r.account_id===old)){$('account').value=old;renderBalance()}if(demo){$('identity').textContent=t('Demostración · datos ficticios');renderHistory()}renderInstitution();renderReport()}
$('language').onchange=changeLanguage;
locale.apply();
