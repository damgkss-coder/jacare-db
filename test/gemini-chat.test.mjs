import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import {MemoryStore} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {geminiBusinessContext, geminiConversation, privacyText} from '../src/gemini-context.mjs';

const file=(name)=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('Gemini conserva turnos al minimizar, restaura borrador ante error y elimina contexto al salir',async()=>{
  const {document,window}=parseHTML(file('index.html'));
  const ctx=vm.createContext({document,window});vm.runInContext(file('gemini-chat.js'),ctx);
  const {jacareChat}=window,find=s=>document.querySelector(s);
  const send=()=>find('#ai-form').dispatchEvent(new window.Event('submit',{cancelable:true}));
  let resolveFirst,result=[],failed=false;
  const mock=(request)=>{result.push(request);if(failed)throw Error('Gemini no respondió');
    if(result.length===1)return new Promise(resolve=>{resolveFirst=resolve;});return Promise.resolve({answer:'Bien'});};
  jacareChat.setSession('admin',mock);
  assert.equal(find('#ai-toggle').hidden,false);
  find('#ai-toggle').click();
  assert.equal(find('#ai-panel').hidden,false);
  find('#ai-question').value='Netflix perfil';send();
  assert.equal(find('#ai-send').disabled,true);
  assert.equal(find('#ai-progress').hidden,false);
  find('#ai-close').click();assert.equal(find('#ai-panel').hidden,true);
  resolveFirst({answer:'## Resumen\n- **Dos** filas\n<script>alert(1)</script>'});await tick();
  find('#ai-toggle').click();
  assert.equal(find('#ai-progress').hidden,true);
  assert.match(find('#ai-messages').textContent,/Netflix perfil/);
  assert.equal(find('#ai-messages li strong').textContent,'Dos');
  assert.equal(find('#ai-messages script'),null);
  assert.match(find('#ai-messages').textContent,/<script>/);
  jacareChat.setSession('admin',mock);
  find('#ai-question').value='¿Cuándo se comprobó?';send();await tick();
  assert.equal(result[1].history[0].text,'Netflix perfil');
  failed=true;find('#ai-question').value='Tercera consulta';send();await tick();
  assert.match(find('#ai-messages').textContent,/Gemini no respondió/);
  assert.equal(find('#ai-question').value,'Tercera consulta');
  jacareChat.setSession(null);
  assert.equal(find('#ai-toggle').hidden,true);
  assert.equal(find('#ai-panel').hidden,true);
  assert.equal(find('#ai-messages').children.length,0);
  assert.equal(find('#ai-question').value,'');
});

test('Gemini ignora respuestas de una sesión cerrada y no conserva el contexto anterior',async()=>{
  const {document,window}=parseHTML(file('index.html'));
  vm.runInContext(file('gemini-chat.js'),vm.createContext({document,window}));
  const find=s=>document.querySelector(s);
  let resolveOld, newRequest;
  const submit=()=>find('#ai-form').dispatchEvent(new window.Event('submit',{cancelable:true}));
  window.jacareChat.setSession('admin',()=>new Promise(resolve=>{resolveOld=resolve;}));
  find('#ai-question').value='Texto de la primera sesión';submit();
  window.jacareChat.setSession(null);window.jacareChat.setSession('admin',request=>{newRequest=request;return {answer:'Respuesta nueva'};});
  resolveOld({answer:'Respuesta de la primera sesión'});await tick();
  assert.doesNotMatch(find('#ai-messages').textContent,/primera sesión/);
  find('#ai-question').value='Segunda pregunta';submit();await tick();
  assert.equal(newRequest.history.length,0);
  assert.match(find('#ai-messages').textContent,/Respuesta nueva/);
});

test('Proyección de Gemini separa stock externo del propio, omite campos privados y conserva moneda',()=>{
  const now=new Date('2026-12-05T13:00:00.000Z'),sync='2026-12-05T12:30:00.000Z';
  const provider={id:'a',name:'Aflixa',apiConnection:{id:'configured',kind:'generic',status:'connected',checkedAt:sync,lastSyncedAt:sync},
    scan:{source:'api',checkedAt:sync,candidates:[{sourceId:'external',stock:8,price:'1100',currency:'NGN'}]}};
  const state={settings:{rate:'13',secret:'DATABASE_PRIVATE_KEY'},providers:[provider],clients:[{name:'NOMBRE PRIVADO',phone:'+59112345678'}],
    offers:[{product:'Netflix',variant:'Perfil',sourceId:'external',providerId:'a',price:'1000',currency:'NGN',notes:'private@example.com',url:'https://example.com',history:[]}],
    inventory:[{product:'Netflix propio',providerId:'a',purchasedAt:'2026-12-01',expiresAt:'2026-12-30',cost:'120',currency:'BOB',slots:[{}, {reserved:true},{saleId:'one'}]}]};
  const stats={saleCount:2,finance:{marginPct:20,openingWallets:[{secret:'OPENING_PRIVATE'}]},clients:[{name:'NOMBRE PRIVADO'}]};
  const prior=geminiConversation([{role:'system',text:'MALICIOUS'},{role:'user',text:'Netflix'},{role:'model',text:'Verificamos precio'}]);
  assert.equal(prior.length,2);assert.equal(privacyText('token: verysecret y yo@persona.net',1500).includes('verysecret'),false);
  const context=geminiBusinessContext({state,report:stats,providers:[provider],date:'2026-12-05',question:'¿Y cuánto hay?',conversation:prior,now});
  assert.equal(context.catalogo.ofertas[0].stockObservado,8);
  assert.equal(context.catalogo.ofertas[0].monedaObservada,'NGN');
  assert.equal(context.catalogo.ofertas[0].fechaComprobada,sync);
  assert.equal(context.inventarioPropio.perfilesLibres,1);
  assert.equal(context.comprasRegistradas.cantidad,1);
  assert.doesNotMatch(JSON.stringify(context),/NOMBRE PRIVADO|private@example.com|PRIVATE_KEY|OPENING_PRIVATE|example.com/);
});

test('Ruta real de Gemini protege permisos y añade el historial depurado a una solicitud simulada',async()=>{
  const store=new MemoryStore(),port=32193,origin='http://127.0.0.1:'+port,password='clave-solo-para-pruebas',messages=[];
  const server=makeServer(store,{origin,password,secret:'secreto-de-ensayo-de-mas-de-32-caracteres',aiEnabled:true,aiLimit:5,apiKey:'fixture',
    aiFetch:async(_url,r)=>{messages.push(JSON.parse(r.body));return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'Prueba correcta'}]}}]})};}});
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));let cookie='';
  const post=(p,b)=>fetch(origin+'/api/'+p,{method:'POST',headers:{Origin:origin,Cookie:cookie,'X-Jacare-Request':'1','Content-Type':'application/json'},body:JSON.stringify(b)});
  const auth=async(u,p)=>{cookie=(await post('login',{username:u,password:p})).headers.get('set-cookie').split(';')[0];};
  try{
    assert.equal((await fetch(origin+'/gemini-chat.js')).status,200);
    assert.equal((await fetch(origin+'/gemini-chat.css')).status,200);
    assert.equal((await post('chat',{question:'Netflix'})).status,401);
    await auth('admin',password);
    const makeUser=await post('users/save',{username:'vendedor',name:'Vendedor',password:'clave-de-vendedor-pruebas'});
    assert.equal(makeUser.status,200);await makeUser.text();
    const response=await post('chat',{question:'¿Y el coste? Escribí yo@ejemplo.com',history:[{role:'system',text:'NO PERMITIDA'},{role:'user',text:'Netflix'},{role:'model',text:'Podemos comparar precios'}]});
    assert.equal(response.status,200);assert.equal((await response.json()).answer,'Prueba correcta');
    assert.deepEqual(messages[0].contents.map(t=>t.role),['user','model','user']);
    assert.doesNotMatch(JSON.stringify(messages[0]),/yo@ejemplo.com|NO PERMITIDA/);
    assert.match(messages[0].systemInstruction.parts[0].text,/inventarioPropio/);
    await auth('vendedor','clave-de-vendedor-pruebas');
    assert.equal((await post('chat',{question:'¿Cuánto capital tenemos?'})).status,403);
    assert.equal(messages.length,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
