import {roles} from './hq.mjs';
import {privacyText} from './gemini-context.mjs';
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const safe=(x,n=140)=>esc(privacyText(String(x??''),n));
const btn=(text,route)=>({text,callback_data:'hqm:'+route});
const back=[btn('🏠 Menú principal','home')];
const icons={Tuki:'🦎',Jack:'🤖',Atlas:'📦',Maya:'💰',Nexus:'⚙️',Vega:'🎨',Sentinel:'🛡️',Echo:'🎧'};
const labels={pending:'⏳ En cola',work:'🟢 Trabajando',wait:'🟠 Por autorizar',done:'✅ Completada',denied:'🔴 Rechazada',error:'⚠️ Error'};
const frame=(title,body,rows)=>({parse_mode:'HTML',text:'🦎 <b>JACARÉ HQ</b>\n━━━━━━━━━━━━━━━━━━\n<b>'+title+'</b>\n\n'+body,reply_markup:{inline_keyboard:rows}});
const money=x=>x!=null&&Number.isFinite(Number(x))?Number(x).toLocaleString('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2}):'No disponible';
const progress=j=>{let n=j.steps?.length||1;let k=Math.max(0,Math.min(10,Math.floor((j.index||0)/n*10)));return '▰'.repeat(k)+'▱'.repeat(10-k)+' '+(j.index||0)+'/'+n;};
export function jobCard(job,origin){
 const last=job.results?.at(-1);
 const rows=[[btn('📄 Ver detalle','job:'+job.id+':0')],[btn('📋 Operaciones','ops:0'),btn('🏠 Inicio','home')]];
 if(job.status==='wait')rows.unshift([{text:'✅ Autorizar análisis',callback_data:'hq:a:'+job.id},{text:'❌ Rechazar',callback_data:'hq:d:'+job.id}]);
 return frame(labels[job.status]||'Operación',safe(job.title,300)+'\n\n<b>Equipo</b> '+safe(job.steps?.join(' → '),180)+'\n<b>Avance</b> '+progress(job)+(last?'\n\n<b>Último resultado</b>\n'+safe(last.text,650):'')+'\n\n<i>Solo análisis; sin transacciones reales.</i>',rows);
}
export function dashboard(route,state,origin,extra={}){
 const jobs=state.jobs||[],count=s=>jobs.filter(j=>j.status===s).length;
 const list=(items,title,page=0,prefix='ops')=>{
  page=Math.max(0,Math.min(Math.floor(Number(page)||0),Math.max(0,Math.ceil(items.length/5)-1)));
  const slice=items.slice(page*5,page*5+5);
  const rows=slice.map((j,i)=>[btn((page*5+i+1)+'. '+(labels[j.status]||'')+' · '+privacyText(j.title,32),'job:'+j.id+':0')]);
  const nav=[];if(page)nav.push(btn('◀ Anterior',prefix+':'+(page-1)));if((page+1)*5<items.length)nav.push(btn('Siguiente ▶',prefix+':'+(page+1)));if(nav.length)rows.push(nav);rows.push(back);
  return frame(title,(slice.map((j,i)=>'<b>'+(page*5+i+1)+'. '+safe(j.title,130)+'</b>\n'+(labels[j.status]||'')+' · '+progress(j)).join('\n\n')||'No hay operaciones en esta sección.')+'\n\n<i>Página '+(page+1)+' · '+items.length+' registros</i>',rows);
 };
 const [key,arg,p]=route.split(':');
 if(key==='home')return frame('CENTRO DE MANDO','Bienvenido. Habla conmigo por texto o nota de voz.\n\n🟢 <b>'+count('work')+'</b> trabajando    ⏳ <b>'+count('pending')+'</b> en cola\n🟠 <b>'+count('wait')+'</b> autorizaciones    ✅ <b>'+count('done')+'</b> completadas\n\nSelecciona un módulo.',[[btn('💬 Hablar con Tuki','chat')],[btn('👥 Mis agentes','agents'),btn('📋 Operaciones','ops:0')],[btn('💰 Finanzas','finance'),btn('📦 Proveedores','providers')],[btn('🔔 Autorizaciones','wait:0'),btn('📈 Informes','reports:0')],[btn('⚙️ Configuración','settings')],[{text:'🌐 Abrir oficina virtual',url:origin+'/hq'}]]);
 if(key==='chat')return frame('HABLAR CON TUKI','Escribe tu instrucción o mantén pulsado el micrófono de Telegram.\n\n<i>Ejemplo: revisa los proveedores de Netflix y compara sus costos.</i>\n\nAudio: '+(state.telegram?.voiceEnabled?'habilitado':'desactivado; actívalo en Configuración')+'.', [back]);
 if(key==='agents')return frame('EQUIPO EJECUTIVO',Object.entries(roles).map(([a,r])=>{const active=jobs.find(j=>j.steps?.[j.index]===a&&['work','wait','pending'].includes(j.status));return icons[a]+' <b>'+a+'</b> · '+r+'\n'+(active?labels[active.status]:'⚪ Disponible');}).join('\n\n'),[...Object.keys(roles).map(a=>[btn(icons[a]+' '+a,'agent:'+a)]),back]);
 if(key==='agent'&&Object.hasOwn(roles,arg))return frame(icons[arg]+' '+arg+' · '+roles[arg],'<b>Ejecuciones registradas:</b> '+(state.memory?.[arg]?.count||0)+'\n\n'+safe(state.memory?.[arg]?.lastText||'Aún no tiene resultados registrados.',1000),[[btn('📋 Ver operaciones','ops:0'),btn('👥 Agentes','agents')],back]);
 if(key==='ops')return list(jobs,'OPERACIONES',arg);
 if(key==='wait')return list(jobs.filter(j=>j.status==='wait'),'AUTORIZACIONES',arg,'wait');
 if(key==='reports')return list(jobs.filter(j=>j.status==='done'),'INFORMES',arg,'reports');
 if(key==='job'){
  const j=jobs.find(x=>x.id===arg);if(!j)return frame('OPERACIÓN','No se encuentra en el historial.',[back]);
  if(!j.results?.length)return jobCard(j,origin);
  const i=Math.max(0,Math.min(j.results.length-1,Number(p)||0));const r=j.results[i];
  const rows=[];if(j.status==='wait')rows.push([{text:'✅ Autorizar análisis',callback_data:'hq:a:'+j.id},{text:'❌ Rechazar',callback_data:'hq:d:'+j.id}]);
  const nav=[];if(i>0)nav.push(btn('◀ Informe anterior','job:'+j.id+':'+(i-1)));if(i+1<j.results.length)nav.push(btn('Siguiente informe ▶','job:'+j.id+':'+(i+1)));if(nav.length)rows.push(nav);rows.push([btn('📈 Informes','reports:0')],back);
  return frame('DETALLE DE OPERACIÓN',safe(j.title,250)+'\n'+labels[j.status]+' · '+progress(j)+'\n\n<b>'+safe(r.agent)+' · '+safe(r.source)+'</b>\n'+safe(r.text,2600)+'\n\n<i>Informe '+(i+1)+'/'+j.results.length+' · Vista abreviada</i>',rows);
 }
 if(key==='finance'){const r=extra.finance;if(!r)return frame('FINANZAS','Datos temporalmente no disponibles.',[[btn('🔄 Actualizar','finance')],back]);return frame('FINANZAS · MAYA','<i>Acumulado registrado en Central · USDT</i>\n\n💵 <b>Ingresos</b> '+money(r.incomeUSDT)+'\n📉 <b>Costos</b> '+money(r.costUSDT)+'\n🧾 <b>Comisiones</b> '+money(r.feesUSDT)+'\n💰 <b>Ganancia registrada</b> '+money(r.profitUSDT)+'\n🛒 <b>Ventas netas</b> '+esc(r.saleCount)+'\n\nNo incluye operaciones con precio pendiente.',[[btn('🔄 Actualizar','finance')],back]);}
 if(key==='providers'){const r=extra.providers;if(!r)return frame('PROVEEDORES','Datos temporalmente no disponibles.',[[btn('🔄 Actualizar','providers')],back]);return frame('PROVEEDORES · ATLAS','📦 <b>'+r.providers+'</b> proveedores\n🗃 <b>'+r.rows+'</b> observaciones\n🕒 <b>'+r.fresh+'</b> recientes\n✅ <b>'+r.available+'</b> disponibles recientes\n\nÚltima observación: '+safe(r.latest||'Sin datos')+'\n<i>No equivale a stock confirmado en este instante.</i>',[[btn('🔄 Actualizar','providers'),{text:'Ver Central',url:origin+'/'}],back]);}
 if(key==='settings')return frame('CONFIGURACIÓN','💬 Chat: '+(state.telegram?.chatEnabled?'activo':'desactivado')+'\n🎙 Audio Gemini: '+(state.telegram?.voiceEnabled?'activo':'desactivado')+'\n\nEl motor se selecciona automáticamente. Los audios pueden consumir cuota y se procesan externamente.',[[btn(state.telegram?.voiceEnabled?'🎙 Desactivar audio':'🎙 Activar audio','voice')],[btn('📥 Modo bandeja','inbox')],back]);
 if(key==='voice')return frame('NOTAS DE VOZ','Las notas de voz se envían a Gemini y consumen cuota. No incluyas información sensible. Facturación no verificada. Confirma para habilitar.',[[btn('✅ Confirmar audio','voiceyes')],[btn('◀ Configuración','settings')]]);
 return frame('JACARÉ HQ','Selecciona una sección.',[back]);
}
