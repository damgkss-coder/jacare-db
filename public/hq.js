'use strict';
const roles={Tuki:['Dirección','🦎'],Jack:['Ventas','🤖'],Atlas:['Compras','💻'],Maya:['Finanzas','💰'],Nexus:['Tecnología','⚙️'],Vega:['Marketing','🎨'],Sentinel:['Auditoría','🛡️'],Echo:['Soporte','🎧']},labels={pending:'Pendiente',work:'Trabajando',wait:'Por autorizar',done:'Completada',denied:'Rechazada',error:'Error'};
const $=id=>document.getElementById(id),node=(t,s,c)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;if(c)n.className=c;return n;};
for(const a of ['auto','Equipo',...Object.keys(roles)]){const n=node('option',a==='auto'?'Automática · Tuki decide':a==='Equipo'?'Equipo comercial completo':a+' · '+roles[a][0]);n.value=a;$('agent').append(n);}
let loading=false,posting=false,connected=false;
async function api(path,b){const r=await fetch(path,b?{method:'POST',headers:{'Content-Type':'application/json','x-jacare-request':'1'},body:JSON.stringify(b)}:{cache:'no-store'});const v=await r.json();if(!r.ok)throw Error(v.error||'Error '+r.status);return v;}
function show(s){
 const jobs=s.jobs||[];window.hqScene?.update(jobs);$('memory').replaceChildren();for(const [a,m] of Object.entries(s.memory||{})){const d=node('div',undefined,'memory-row');d.append(node('b',a+' · '+m.count+' ejecuciones'),node('small',m.lastAt?new Date(m.lastAt).toLocaleString('es-BO'):'Sin actividad'),node('p',m.lastText||''));$('memory').append(d);}if(!Object.keys(s.memory||{}).length)$('memory').append(node('p','Los resultados se guardan cuando se completan tareas.'));$('mode').querySelector('[value=ai]').disabled=!s.aiReady;$('mode').querySelector('[value=ollama]').disabled=!s.ollamaReady;if($('mode').selectedOptions[0]?.disabled)$('mode').value='rules';$('engineStatus').textContent='Gemini: '+(s.aiReady?'configurado · cuota no verificada':'no configurado')+' · Ollama: '+(s.ollamaReady?'configurado · conexión aún no verificada':'requiere servidor local')+' · Reglas: disponibles';$('stats').replaceChildren();for(const [name,status] of [['En cola','pending'],['Trabajando','work'],['Por autorizar','wait'],['Completadas','done']]){const d=node('div');d.append(node('strong',jobs.filter(j=>j.status===status).length),node('small',name));$('stats').append(d);}
 $('office').replaceChildren();for(const [a,[role,emoji]] of Object.entries(roles)){const j=jobs.find(j=>j.steps[j.index]===a&&j.status==='work')||jobs.find(j=>j.steps[j.index]===a&&j.status==='wait')||jobs.find(j=>j.steps[j.index]===a&&j.status==='pending');const r=node('div',undefined,'room '+(j?.status||''));r.tabIndex=0;r.setAttribute('role','button');r.append(node('b',a),node('small',role),node('div',j?labels[j.status]:'Disponible'),node('div',undefined,'desk'),node('span',emoji,'avatar'));r.onclick=()=>{$('agent').value=a;$('title').focus();};r.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();r.click();}};$('office').append(r);}
 $('jobs').replaceChildren();if(!jobs.length)$('jobs').append(node('p','Sin tareas. Asigna una operación al equipo.'));for(const j of jobs){const d=node('article',undefined,'job');d.append(node('b',j.title),node('div',labels[j.status]+' · '+j.mode+' · '+j.index+'/'+j.steps.length,j.status),node('small',j.steps.join(' → ')));if(j.error)d.append(node('p',j.error,'error'));for(const v of j.results){d.append(node('h3',v.agent+' · '+v.source),node('pre',v.text));}const act=(action,label)=>{const b=node('button',label);b.onclick=()=>command({action,id:j.id});d.append(b);};if(j.status==='wait'){act('approve','Autorizar análisis');act('deny','Rechazar');}if(j.status==='error')act('retry','Reintentar');$('jobs').append(d);}
 $('events').replaceChildren();for(const e of s.events||[])$('events').append(node('div',new Date(e.at).toLocaleString('es-BO')+' · '+e.text,'event'));
}
async function refresh(){if(loading)return;loading=true;try{const data=await api('/api/hq');connected=true;$('connection').textContent='● Central conectado · cola persistente · '+(data.aiReady?'Gemini configurado (cuota no verificada)':'Gemini no configurado · reglas disponibles');show(data);}catch(e){connected=false;$('connection').textContent=e.message+' · Regresa a Central para iniciar sesión administrativa.';}finally{loading=false;$('submit').disabled=!connected||posting;}}
async function command(b){if(posting)return;posting=true;$('submit').disabled=true;try{await api('/api/hq',b);await refresh();}catch(e){$('connection').textContent=e.message;}finally{posting=false;$('submit').disabled=!connected;}}
$('form').onsubmit=async e=>{e.preventDefault();const mode=$('mode').value;if(mode==='ai'&&!confirm('Gemini consumirá la cuota existente de Central. Confirma que tu proyecto tiene cuota gratuita y no incluyas información sensible.'))return;await command({action:'create',agent:'TukiAuto',target:$('agent').value,title:$('title').value,mode,approval:$('approval').checked});};$('refresh').onclick=refresh;refresh();setInterval(refresh,3000);

// Browser speech recognition; never auto-submit dictated text.
const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
let recognition=null;
if(!SpeechRecognition){$('mic').disabled=true;$('voiceStatus').textContent='Este navegador no admite dictado web. Puedes escribir la instrucción.';}
else{
 $('mic').onclick=()=>{
  if(recognition)return;
  const r=new SpeechRecognition();recognition=r;r.lang='es-BO';r.continuous=true;r.interimResults=true;
  const original=$('title').value.trim();let finalText='';
  $('voiceStatus').textContent='Solicitando permiso. El navegador puede procesar la voz en un servicio externo; no dictes información sensible.';
  r.onstart=()=>{$('mic').disabled=true;$('stopMic').disabled=false;$('voiceStatus').textContent='Escuchando…';};
  r.onresult=e=>{let interim='';for(let i=e.resultIndex;i<e.results.length;i++){const text=e.results[i][0].transcript;if(e.results[i].isFinal)finalText+=' '+text;else interim+=' '+text;}$('title').value=[original,finalText.trim(),interim.trim()].filter(Boolean).join(' ').slice(0,600);};
  let failed=false;r.onerror=e=>{failed=true;$('voiceStatus').textContent='No se pudo completar el dictado ('+e.error+'). Revisa permisos o escribe.';};
  r.onend=()=>{recognition=null;$('mic').disabled=false;$('stopMic').disabled=true;if(!failed)$('voiceStatus').textContent='Dictado terminado. Revisa el texto antes de enviarlo.';};
  try{r.start();}catch{recognition=null;$('mic').disabled=false;$('voiceStatus').textContent='No se pudo iniciar el micrófono.';}
 };
 $('stopMic').onclick=()=>recognition?.stop();
}
