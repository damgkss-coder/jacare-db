import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore} from '../src/store.mjs';
import {configure} from '../src/config.mjs';
import {validateBackup} from '../src/validation.mjs';
import {capital} from '../src/ledger.mjs';
import {generate} from '../src/gemini.mjs';
import {makeServer} from '../src/server.mjs';
const set=(walletId,amount,expectedBalance='0')=>({type:'set_balance',walletId,amount,expectedBalance,rate:'13',note:'Saldo actual'});
test('Saldos absolutos, cero, idempotencia y concurrencia sin ganancias ficticias',async()=>{
 const s=new MemoryStore();await s.operation(set('bank','80'),'one');await s.operation(set('bank','80'),'one');
 assert.equal((await s.read()).wallets[0].balance,'80.000000');
 await assert.rejects(s.operation(set('bank','90'),'stale'),/cambió/);
 await assert.rejects(s.operation(set('bank','-1','80'),'negative'),/Monto/);
 await s.operation(set('bank','0','80'),'zero');
 const b=await s.backup();assert.equal(b.state.wallets[0].balance,'0.000000');assert.ok(b.operations.every(o=>o.profitUSDT==='0.000000'));validateBackup(b);
});
test('Dinero en proveedor, venta y cliente independiente sin saldo',async()=>{
 const s=new MemoryStore();await s.change('client',0,state=>configure(state,'client',{name:'Ana',phone:'+59170000000'}));
 assert.equal((await s.read()).clients.length,1);assert.equal((await s.read()).operations.length,0);
 await s.operation(set('tecno','5'),'initial');
 assert.equal(capital(await s.read(),'13').retainedUSDT,'5.000000');
 await s.operation({type:'sale',providerId:'tecno',destinationId:'bank',cost:'3',received:'65',rate:'13',product:'Netflix',client:{name:'Ana',phone:'+59170000000'}},'sale');
 const b=await s.backup();assert.equal(b.state.wallets.find(w=>w.id==='tecno').balance,'2.000000');assert.equal(b.state.clients.length,1);assert.equal(b.operations[1].profitUSDT,'2.000000');validateBackup(b);
});
test('Actualización de cuenta antigua conserva historial y permite restaurar backup',async()=>{
 const s=new MemoryStore(),old=s.state.wallets.find(w=>w.id==='tecno');old.currency='CREDIT';old.basisUSDT='0';
 await s.operation({type:'deposit',walletId:'tecno',amount:'9.09',basisUSDT:'10',rate:'13',note:'Saldo antiguo'},'legacy');
 await s.operation({...set('tecno','8','9.09'),currency:'USDT'},'migrate');
 const b=await s.backup(),p=b.state.providers.find(p=>p.id==='tecno'),w=b.state.wallets.find(w=>w.id===p.walletId);
 assert.equal(w.currency,'USDT');assert.equal(w.balance,'8.000000');assert.notEqual(w.id,'tecno');assert.equal(b.state.wallets.find(w=>w.id==='tecno').balance,'0.000000');validateBackup(b);
 await assert.rejects(s.operation({type:'reversal',targetId:b.operations[0].id,rate:'13',note:'Prueba'},'undo'),/actualizado/);
 assert.throws(()=>configure(s.state,'archive',{collection:'wallets',id:'tecno'}),/reemplazado/);
});
test('Gemini identifica modelo retirado sin revelar claves ni cambiar a otro modelo',async()=>{
 const urls=[];const f=async(url)=>{urls.push(url);return url.includes(':generateContent')?{ok:false,status:404}:{ok:true,json:async()=>({models:[{name:'models/gemini-test-flash',supportedGenerationMethods:['generateContent']}]})};};
 await assert.rejects(generate({model:'models/old-model',apiKey:'secret'}, {},f),/gemini-test-flash/);assert.equal(urls.length,2);assert.ok(urls.every(u=>!u.includes('secret')));
 await assert.rejects(generate({model:'test',apiKey:'secret'}, {},async()=>({ok:false,status:429})),/cuota/);
 assert.equal(await generate({model:'test',apiKey:'secret'}, {},async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'Correcto'}]}}]})})),'Correcto');
});
test('Prueba real de ruta HTTP de Gemini con proveedor simulado y CSP para revisión',async()=>{
 const store=new MemoryStore(),origin='http://127.0.0.1:32188';let calls=0;
 const server=makeServer(store,{origin,password:'una-contrasena-de-prueba-larga',secret:'secreto-de-prueba-con-mas-de-32-caracteres',apiKey:'never-expose',aiEnabled:true,model:'test-model',aiLimit:1,aiFetch:async()=>{calls++;return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'Conexión correcta'}]}}]})};}});
 await new Promise(resolve=>server.listen(32188,'127.0.0.1',resolve));let cookie='';
 const post=(p,b)=>fetch(origin+'/api/'+p,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Jacare-Request':'1',Cookie:cookie},body:JSON.stringify(b)});
 try{
  assert.equal((await post('ai/check',{})).status,401);
  const login=await post('login',{password:'una-contrasena-de-prueba-larga'});cookie=login.headers.get('set-cookie').split(';')[0];
  const r=await post('ai/check',{});assert.equal(r.status,200);const result=await r.text();assert.match(result,/comprobada/);assert.ok(!result.includes('never-expose'));assert.equal(calls,1);
  assert.equal((await post('ai/check',{})).status,429);assert.equal(calls,1);
  assert.match((await fetch(origin)).headers.get('content-security-policy'),/frame-src https:/);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
