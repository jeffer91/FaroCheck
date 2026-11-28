import {createDiagnosticService} from './diagnostics.mjs';
export function mountDiagnostics(root,{rpc,language='es'}={}){
 const service=createDiagnosticService(rpc),lang=['es','en','pt'].includes(language)?language:'es',L=['es','en','pt'].indexOf(lang);
 const t=(es,en,pt)=>[es,en,pt][L],el=(tag,value,parent=root)=>{const n=document.createElement(tag);if(value!==null)n.textContent=String(value);parent.append(n);return n};
 let disposed=false,busy=false;
 const labels={unknown:t('Sin observación','Not observed','Sem observação'),stale:t('Medición vencida','Stale observation','Medição expirada'),ok:t('Última prueba satisfactoria','Last check passed','Último teste aprovado'),failed:t('Última prueba fallida','Last check failed','Último teste falhou')};
 const date=v=>v?new Date(v).toLocaleString(lang):t('Sin evidencia','No evidence','Sem evidência');
 async function refresh(){
 if(disposed||busy)return;busy=true;root.replaceChildren();el('h2',t('Diagnóstico y recuperación','Diagnostics and recovery','Diagnóstico e recuperação'));el('p',t('Consultando servidor...','Loading server...','Consultando servidor...'));
 try{
 const s=await service.snapshot();if(disposed)return;if(!Array.isArray(s?.components)||s.components.length!==5||!Array.isArray(s.alerts)||s.alerts.length>14)throw Error('invalid snapshot');
 root.replaceChildren();el('h2',t('Diagnóstico y recuperación','Diagnostics and recovery','Diagnóstico e recuperação'));el('small',date(s.as_of));const reload=el('button',t('Actualizar','Refresh','Atualizar'));reload.onclick=refresh;
 for(const c of s.components)el('p',c.component+' · '+(labels[c.state]??labels.unknown)+' · '+date(c.checked_at));
 el('h3',t('Alertas registradas','Recorded alerts','Alertas registradas'));
 if(!s.alerts.length)el('p',t('Sin registros de alertas. Esto no confirma salud; requiere monitoreo activo.','No alert records. This does not confirm health; active monitoring required.','Sem registros de alertas. Isso não confirma saúde; monitoramento ativo necessário.'));
 for(const a of s.alerts){const row=el('article',null);el('strong',a.code+' · '+a.severity,row);el('p',(a.active?t('Abierta','Open','Aberta'):t('Resuelta','Resolved','Resolvida'))+' · '+a.affected+' · '+date(a.last_seen_at),row);
 if(a.active&&!a.acknowledged_at){const b=el('button',t('Reconocer alerta','Acknowledge alert','Reconhecer alerta'),row);b.onclick=async()=>{if(disposed||busy)return;busy=true;b.disabled=true;try{if(await service.acknowledge(a.code)!==true)throw Error();busy=false;await refresh()}catch{if(!disposed)el('p',t('Acción no confirmada; actualiza.','Action not confirmed; refresh.','Ação não confirmada; atualize.'),row)}finally{busy=false;b.disabled=false}}}
 else if(a.acknowledged_at)el('small',t('Reconocida','Acknowledged','Reconhecida')+' · '+date(a.acknowledged_at),row);
 }
 el('h3',t('Evidencia de respaldo y restauración','Backup and restore evidence','Evidência de backup e restauração'));el('p',t('Último respaldo verificado','Last verified backup','Último backup verificado')+': '+date(s.backup_verified_at));el('p',t('Última restauración verificada','Last verified restore','Última restauração verificada')+': '+date(s.restore_verified_at));el('small',t('Reconocer una alerta no la resuelve. No se ejecutan restauraciones desde este panel.','Acknowledgment does not resolve an alert. This panel does not execute restores.','Reconhecer não resolve um alerta. Este painel não executa restaurações.'));
 }catch{if(!disposed){root.replaceChildren();el('p',t('Diagnóstico no disponible.','Diagnostics unavailable.','Diagnóstico indisponível.'));const b=el('button',t('Reintentar','Retry','Tentar novamente'));b.onclick=refresh}}finally{busy=false}
 }
 refresh();return {dispose(){disposed=true;root.replaceChildren()}};
}
