import {randomUUID} from 'node:crypto';
export const roles={Tuki:'Dirección',Jack:'Ventas',Atlas:'Compras',Maya:'Finanzas',Nexus:'Tecnología',Vega:'Marketing',Sentinel:'Auditoría',Echo:'Soporte'};
const now=()=>new Date().toISOString();
const empty=()=>({jobs:[],events:[],memory:{}});
const clean=(s,n)=>String(s??'').trim().slice(0,n);
const event=(s,text)=>{s.events.unshift({at:now(),text});s.events=s.events.slice(0,100);};
const team=['Atlas','Maya','Jack','Sentinel','Tuki'];
// Tuki receives every new UI request. Routing is deterministic and costs no AI calls.
export function routeTask(title,target){
 if(target==='Equipo')return ['Tuki',...team];
 if(target&&target!=='Tuki'&&target!=='auto'&&Object.hasOwn(roles,target))return ['Tuki',target,'Tuki'];
 const t=String(title).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
 const routes=[
 ['Nexus',/\b(nexus|github|render|servidor|api|codigo|automatiza\w*|error tecnico|sistema|tecnologia)\b/],
 ['Atlas',/\b(atlas|proveedor\w*|stock|precio\w*|costo\w*|compr\w*|catalogo|disponibilidad|netflix|spotify|disney|streaming)\b/],
 ['Maya',/\b(maya|ganancia\w*|margen\w*|rentabilidad|finanza\w*|saldo\w*|presupuesto|ingreso\w*|gasto\w*)\b/],
 ['Jack',/\b(jack|venta\w*|cliente\w*|pedido\w*|cotiza\w*|comercial)\b/],
 ['Vega',/\b(vega|marketing|campana\w*|promocion\w*|publicidad|publica\w*|contenido|redes)\b/],
 ['Echo',/\b(echo|soporte|reclamo\w*|garantia\w*|renovacion\w*|problema\w*)\b/],
 ['Sentinel',/\b(sentinel|audita\w*|riesgo\w*|seguridad|fraude|verifica\w*)\b/]
 ];
 const matches=routes.filter(([,r])=>r.test(t)).map(([a])=>a);
 return matches.length?['Tuki',...matches,'Tuki']:['Tuki'];
}
export function createHQ(store,{snapshot,askAI,autoAudit=false,notifyApproval,notifyResult,transcribeVoice,chooseEngine=()=> 'rules'}){
 let busy=false;
 const read=async()=>{const h=store.readHQ?await store.readHQ():(await store.read()).hq;return {...(h||empty()),memory:h?.memory||{}};};
 const change=(fn)=>store.change('hq:job',null,s=>{s.hq||=empty();return fn(s.hq);});
 async function command(b){
  if(!b||typeof b!=='object'||Array.isArray(b))throw Error('Solicitud inválida.');
  if(b.action==='telegramSettings')return change(s=>{s.telegram={...(s.telegram||{}),chatEnabled:b.enabled===true,voiceEnabled:b.enabled===true&&b.voice===true};return {ok:true};});
  if(b.action==='voice'){
   if(!transcribeVoice||!/^[-\w]{1,300}$/.test(b.fileId||'')||!/^\d{1,20}$/.test(b.messageId||''))throw Error('Audio no válido.');
   return change(s=>{
    if(!s.telegram?.chatEnabled||!s.telegram?.voiceEnabled)throw Error('Activa el audio primero.');
    s.telegramSeen||=[];if(s.telegramSeen.includes(b.messageId))return {duplicate:true};
    if(s.jobs.length>=60){const i=s.jobs.findLastIndex(j=>['done','denied','error'].includes(j.status));if(i<0)throw Error('Cola llena.');s.jobs.splice(i,1);}
    const job={id:randomUUID(),title:'Nota de voz pendiente de transcripción',agent:'TukiAuto',mode:'auto',steps:['Tuki'],index:0,status:'pending',results:[],createdAt:now(),origin:'telegram',voiceFileId:b.fileId};
    s.jobs.unshift(job);s.telegramSeen=[...s.telegramSeen,b.messageId].slice(-200);event(s,'Tuki recibió una nota de voz');return {ok:true,id:job.id};
   });
  }
  if(b.action==='create'){
   const title=clean(b.title,600),agent=clean(b.agent,20),mode=['ai','ollama','auto'].includes(b.mode)?b.mode:'rules';
   if(!title||!(agent==='TukiAuto'||agent==='Equipo'||Object.hasOwn(roles,agent)))throw Error('Indica tarea y agente.');
   const steps=agent==='TukiAuto'?routeTask(title,clean(b.target,20)):agent==='Equipo'?team:[agent];
   return change(s=>{
    if(b.origin==='telegram'){if(!/^\d{1,20}$/.test(b.messageId||''))throw Error('Mensaje no válido.');if(!s.telegram?.chatEnabled)throw Error('Chat de Tuki desactivado.');s.telegramSeen||=[];if(s.telegramSeen.includes(b.messageId))return {duplicate:true};}
    if(s.jobs.length>=60){const i=s.jobs.findLastIndex(j=>['done','denied','error'].includes(j.status));if(i<0)throw Error('Cola llena. Completa tareas antes de crear otras.');s.jobs.splice(i,1);}
    const sensitive=/\b(comprar|pagar|cobrar|transferir|publicar|eliminar|borrar|desplegar|contratar|recargar|enviar|modificar|ejecutar)\b/i.test(title.normalize('NFD').replace(/\p{M}/gu,''));
    const job={id:randomUUID(),title,agent,mode,steps,index:0,status:b.approval===true||sensitive?'wait':'pending',approvalReason:sensitive?'La instrucción parece implicar una acción externa. Solo se autoriza preparar el análisis; no se ejecutará la acción.':'Autorización solicitada por el propietario.',results:[],createdAt:now()};
    if(b.origin==='telegram'){job.origin='telegram';s.telegramSeen=[...s.telegramSeen,b.messageId].slice(-200);}
    s.jobs.unshift(job);event(s,(agent==='TukiAuto'?'Tuki recibió: ':'Tarea asignada: ')+title);return {ok:true,id:job.id};
   });
  }
  return change(s=>{
   const j=s.jobs.find(x=>x.id===b.id);if(!j)throw Error('Tarea no encontrada.');
   if(b.action==='approve'&&j.status==='wait')j.status='pending';
   else if(b.action==='deny'&&j.status==='wait')j.status='denied';
   else if(b.action==='retry'&&j.status==='error'){j.status='pending';delete j.report;}
   else throw Error('Transición no permitida.');
   if(['approve','deny'].includes(b.action))j.decision={at:now(),via:b.via==='telegram'?'telegram':'web',value:b.action};event(s,j.title+' → '+j.status);return {ok:true};
  });
 }
 async function tick(){
  if(busy)return false;busy=true;let claimed,handled=false;
  try{
   let state=await read();
   if(notifyResult){
    const eligible=j=>j.origin==='telegram'&&['done','denied','error'].includes(j.status)&&!j.report?.sentAt&&(j.report?.attempts||0)<3&&(!j.report?.attemptAt||Date.now()-Date.parse(j.report.attemptAt)>=300000);
    const finished=state.jobs.find(eligible);
    if(finished){const reserved=await change(s=>{const j=s.jobs.find(x=>x.id===finished.id);if(!j||!eligible(j))return {duplicate:true};j.report={attemptAt:now(),attempts:(j.report?.attempts||0)+1};return {ok:true};});
     if(reserved?.ok){handled=true;try{await notifyResult(finished);await change(s=>{const j=s.jobs.find(x=>x.id===finished.id);if(j?.report){j.report.sentAt=now();delete j.report.error;}return {ok:true};});}catch{await change(s=>{const j=s.jobs.find(x=>x.id===finished.id);if(j?.report)j.report.error='No se pudo entregar el informe.';return {ok:true};});}}
    }
   }
   if(notifyApproval){
    const waiting=state.jobs.find(j=>j.status==='wait'&&!j.notice?.sentAt&&(j.notice?.attempts||0)<3&&(!j.notice?.attemptAt||Date.now()-Date.parse(j.notice.attemptAt)>=300000));
    if(waiting){
     const reserved=await change(s=>{const j=s.jobs.find(x=>x.id===waiting.id);if(!j||j.status!=='wait'||j.notice?.sentAt||(j.notice?.attempts||0)>=3||(j.notice?.attemptAt&&Date.now()-Date.parse(j.notice.attemptAt)<300000))return {duplicate:true};j.notice={attemptAt:now(),attempts:(j.notice?.attempts||0)+1};return {ok:true};});
     if(reserved?.ok){handled=true;try{await notifyApproval(waiting);await change(s=>{const j=s.jobs.find(x=>x.id===waiting.id);if(j?.notice){j.notice.sentAt=now();delete j.notice.error;}return {ok:true};});}catch{await change(s=>{const j=s.jobs.find(x=>x.id===waiting.id);if(j?.notice)j.notice.error='No se pudo notificar por Telegram.';return {ok:true};});}}
    }
   }
   if(autoAudit&&!state.jobs.some(j=>['pending','work'].includes(j.status))&&(!state.lastAuditAt||Date.now()-Date.parse(state.lastAuditAt)>=1800000)){
    await change(s=>{if(s.jobs.some(j=>['pending','work'].includes(j.status))||(s.lastAuditAt&&Date.now()-Date.parse(s.lastAuditAt)<1800000))return {duplicate:true};
     if(s.jobs.length>=60){const i=s.jobs.findLastIndex(j=>['done','denied','error'].includes(j.status));if(i<0)return {duplicate:true};s.jobs.splice(i,1);}
     s.lastAuditAt=now();s.jobs.unshift({id:randomUUID(),title:'Revisión automática de catálogo',agent:'Atlas',mode:'rules',steps:['Atlas','Sentinel','Tuki'],index:0,status:'pending',results:[],createdAt:now()});event(s,'Auditoría automática de catálogo en cola');return {ok:true};});state=await read();
   }
   if(state.jobs.some(j=>j.status==='work'&&Date.now()-Date.parse(j.startedAt)>180000)){
    await change(s=>{for(const j of s.jobs)if(j.status==='work'&&Date.now()-Date.parse(j.startedAt)>180000){j.status='error';j.error='Ejecución interrumpida. Reintento manual requerido.';event(s,j.title+' · interrumpida');}return {ok:true};});
   }
   if(!state.jobs.some(j=>j.status==='pending'))return handled;
   claimed=await change(s=>{
    if(s.jobs.some(j=>j.status==='work'))return {duplicate:true};
    const j=[...s.jobs].reverse().find(j=>j.status==='pending');if(!j)return {duplicate:true};
    j.status='work';j.startedAt=now();j.lease=randomUUID();event(s,j.steps[j.index]+' inició '+j.title);return structuredClone(j);
   });
   if(!claimed?.id)return handled;
   handled=true;
   if(claimed.voiceFileId){
    const title=clean(await transcribeVoice(claimed.voiceFileId),600);if(!title)throw Error('No se reconoció voz.');
    await change(s=>{const j=s.jobs.find(x=>x.id===claimed.id);if(!j||j.lease!==claimed.lease||j.status!=='work')return {duplicate:true};
     j.title=title;j.steps=routeTask(title,'auto');j.status='wait';j.approvalReason='Transcripción de voz: confirma que la instrucción reconocida es correcta antes del análisis.';delete j.voiceFileId;event(s,'Audio transcrito; espera confirmación');return {ok:true};});return handled;
   }
   const agent=claimed.steps[claimed.index],facts=await snapshot(claimed.title);
   const routing=claimed.agent==='TukiAuto'&&claimed.index===0&&claimed.steps.length>1;
   const local=routing?'Recibí la instrucción. Delego a '+claimed.steps.slice(1,-1).join(', ')+' y reuniré los resultados.':ruleResult(agent,facts,claimed.results);
   const selected=claimed.mode==='auto'?chooseEngine(agent,claimed.title):claimed.mode;
   const engine=selected==='ollama'?'Ollama':'Gemini';
   const generated=!routing&&['ai','ollama'].includes(selected);
   let analysis='',used=generated;
   if(generated){try{analysis=await askAI(agent,claimed.title,facts,claimed.results,state.memory?.[agent],selected);}catch(e){if(claimed.mode!=='auto')throw e;used=false;analysis='Motor no disponible; se aplicaron reglas sin inventar resultados.';}}
   const output=used?local+'\n\nAnálisis '+engine+':\n'+analysis:local+(analysis?'\n'+analysis:'');
   await change(s=>{
    const j=s.jobs.find(x=>x.id===claimed.id);if(!j||j.lease!==claimed.lease||j.status!=='work')return {duplicate:true};
    j.results.push({agent,at:now(),text:clean(output,6000),source:used?engine+' + datos de Central':'Reglas + datos de Central',...(used?{analysis:clean(analysis,2500)}:{})});
    s.memory||={};const m=s.memory[agent]||{count:0,history:[]};
    m.count++;m.lastAt=now();m.lastText=clean(output,1800);
    m.history=[...(m.history||[]),{at:m.lastAt,mode:claimed.mode,source:j.results.at(-1).source}].slice(-10);s.memory[agent]=m;
    j.index++;j.status=j.index>=j.steps.length?'done':'pending';delete j.error;event(s,agent+' completó '+j.title);return {ok:true};
   });
  }catch(e){
   if(claimed?.id)await change(s=>{const j=s.jobs.find(x=>x.id===claimed.id);if(j?.lease===claimed.lease&&j.status==='work'){j.status='error';j.error=clean(e.message||'Error de ejecución',300);event(s,'Error: '+j.title);}return {ok:true};}).catch(()=>{});
  }finally{busy=false;}
  return handled;
 }
 return {read,command,tick};
}
export function ruleResult(agent,facts,results){
 const {providers,rows,fresh,available,latest,matching}=facts;
 const base='Central · '+providers+' proveedores; '+rows+' observaciones; '+fresh+' recientes; '+available+' disponibles recientes. Última observación: '+(latest||'sin datos')+'.';
 const matches=matching.length?matching.map(r=>r.product+' | '+r.provider+' | '+(r.price==null?'costo no informado':r.price+' '+r.currency)+' | stock '+(r.stock??'no informado')+' | '+(r.fresh?'reciente':'histórico')+' | '+(r.checkedAt||'sin fecha')).join('\n'):'Sin coincidencias específicas; no afirmar disponibilidad ni precio.';
 const prior=results.length?' Recibidos: '+results.map(x=>x.agent).join(', ')+'.':'';
 switch(agent){
  case 'Atlas':return base+'\n'+matches;
  case 'Maya':return 'Control de rentabilidad: '+matches+'\nNo se calcula margen sin precio final confirmado, moneda y comisiones.'+prior;
  case 'Jack':return 'Preparación comercial: '+matches+'\nConfirmar modalidad, duración, garantía y precio de venta antes de ofrecer. No se contactó al cliente.';
  case 'Sentinel':return 'Auditoría: '+base+' No se autoriza compra ni entrega. Stock histórico, desconocido o sin costo requiere revisión.'+prior;
  case 'Nexus':return 'Lectura de Central completada. '+base+' No se modificó código ni infraestructura.';
  case 'Vega':return 'Preparación de campaña: '+base+' Publicar solo condiciones verificadas; no se publicó contenido.';
  case 'Echo':return 'Soporte: solicitar identificador de pedido y comprobar garantía en Central; no solicitar claves ni enviar mensajes.';
  default:return 'Resumen ejecutivo: '+base+prior+'\n'+matches+'\nRevisar resultados y autorizar cualquier operación fuera del piloto.';
 }
}
