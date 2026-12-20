import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore,Store} from '../src/store.mjs';
import {saveAccount,unseal,publicAccount,validateAccounts} from '../src/accounts.mjs';
import {syncSaleAccounts} from '../src/account-model.mjs';
import {validateBackup} from '../src/validation.mjs';
import {accountMessage,whatsappLink} from '../public/account-messages.js';
import {makeServer} from '../src/server.mjs';
import {PGlite} from '@electric-sql/pglite';
const secret='secreto-exclusivo-de-prueba-mayor-de-32-caracteres';
const form={product:'GPT Plus individual',username:'demo@example.test',password:'Clave-de-prueba-!&+',pin:'1234',clientName:'Karla',phone:'+59170000000',purchasedAt:'2026-10-01',expiresAt:'2026-11-01',cost:'1',currency:'USDT',rate:'13',accountType:'Perfil 5'};
const sale={type:'sale',providerId:'gudfy',destinationId:'bank',historical:true,saleDate:'2026-10-01',costCurrency:'USDT',cost:'1',received:'20',rate:'13',product:'GPT Plus individual',expiresAt:'2026-11-01',client:{name:'Karla',phone:'+59170000000'}};
test('Credenciales cifradas: conservación al editar, borrado y clave/contexto incorrectos',()=>{
 const s={accounts:[]};const r=saveAccount(s,form,secret),a=s.accounts[0];assert.equal(r.id,a.id);
 assert.ok(!JSON.stringify(a).includes(form.password));assert.equal(a.costBOB,'13.000000');assert.equal(unseal(a,secret).password,form.password);
 assert.equal(publicAccount(a).sealed,undefined);assert.equal(publicAccount(a).hasPassword,true);
 assert.throws(()=>unseal(a,'otra-clave'),/SESSION_SECRET/);
 assert.throws(()=>unseal({...a,id:'otro-id'},secret),/SESSION_SECRET/);
 saveAccount(s,{...form,id:a.id,password:'',pin:''},secret);assert.equal(unseal(a,secret).pin,'1234');
 saveAccount(s,{...form,id:a.id,password:'',pin:'',clearPassword:true,clearPin:true},secret);
 assert.deepEqual(unseal(a,secret),{password:'',pin:''});assert.equal(a.hasPassword,false);validateAccounts(s);
 assert.throws(()=>saveAccount(s,{...form,expiresAt:'2026-02-30'},secret),/fechas/);
});
test('Ventas crean ficha una sola vez, importación no mueve dinero y anulación desactiva ficha',async()=>{
 const s=new MemoryStore(),before=(await s.read()).wallets;
 await s.operation(sale,'old');await s.operation(sale,'old');assert.equal(s.state.accounts.length,1);
 const a=s.state.accounts[0];assert.equal(a.client.name,'Karla');assert.equal(a.costBOB,'13.000000');assert.equal(a.purchasedAt,'2026-10-01');
 delete s.state.accounts;assert.equal(syncSaleAccounts(s.state,s.state.operations),1);assert.equal(syncSaleAccounts(s.state,s.state.operations),0);
 assert.deepEqual(s.state.wallets,before);
 await s.operation({type:'reversal',targetId:s.state.operations[0].id,note:'Corrección',rate:'13'},'undo');assert.equal(s.state.accounts[0].cancelled,true);
 validateBackup(await s.backup());
});
test('Plantillas personalizadas y enlaces codificados, sin enviar mensajes',()=>{
 const s={accounts:[]};saveAccount(s,form,secret);const a=s.accounts[0],creds=unseal(a,secret);
 const msg=accountMessage('delivery',a,creds);assert.match(msg,/Karla/);assert.match(msg,/GPT Plus individual/);assert.ok(msg.includes(form.password));assert.match(msg,/\*PIN:\* 1234/);assert.match(msg,/Un solo dispositivo y perfil/);
 const url=new URL(whatsappLink(a.client.phone,msg));assert.equal(url.hostname,'wa.me');assert.equal(url.pathname,'/59170000000');assert.equal(url.searchParams.get('text'),msg);
 assert.ok(!accountMessage('rules',a).includes(form.password));assert.ok(!accountMessage('expiry',a).includes(form.password));assert.match(accountMessage('expiry',a),/renovarla/);
 assert.throws(()=>accountMessage('expiry',{...a,expiresAt:''}),/fecha/);assert.throws(()=>whatsappLink('70000000',msg),/código/);
});
test('PostgreSQL conserva ficha y credenciales cifradas sin alterar el libro de ventas',async()=>{
 const db=new PGlite();await db.waitReady;const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const store=new Store({query,connect:async()=>({query,release(){}})});
 try{
  await store.init();await store.operation(sale,'sql-sale');const initial=await store.read();assert.equal(initial.accounts.length,1);
  await store.change('account',initial.revision,s=>saveAccount(s,{...form,id:initial.accounts[0].id},secret));
  const persisted=await store.read();assert.equal(unseal(persisted.accounts[0],secret).password,form.password);assert.deepEqual(persisted.wallets,initial.wallets);
  const backup=await store.backup();assert.ok(!JSON.stringify(backup).includes(form.password));validateBackup(backup);
 }finally{await db.close();}
});
test('HTTP: contraseñas ausentes de estado, acceso autenticado y CSRF para revelarlas',async()=>{
 const store=new MemoryStore();saveAccount(store.state,form,secret);
 const origin='http://127.0.0.1:32189',server=makeServer(store,{origin,password:'contraseña-de-prueba-larga',secret,aiEnabled:false});
 await new Promise(resolve=>server.listen(32189,'127.0.0.1',resolve));let cookie='';
 const post=(path,b,requestOrigin=origin)=>fetch(origin+'/api/'+path,{method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json','X-Jacare-Request':'1',Cookie:cookie},body:JSON.stringify(b)});
 try{
  const id=store.state.accounts[0].id;assert.equal((await post('accounts/secret',{id})).status,401);
  const login=await post('login',{password:'contraseña-de-prueba-larga'});cookie=login.headers.get('set-cookie').split(';')[0];
  const state=await (await fetch(origin+'/api/state',{headers:{Cookie:cookie}})).json();assert.equal(state.accounts[0].sealed,undefined);assert.ok(!JSON.stringify(state).includes(form.password));
  assert.equal((await post('accounts/secret',{id},'https://otro.example')).status,403);
  const reveal=await post('accounts/secret',{id});assert.equal((await reveal.json()).password,form.password);assert.equal(reveal.headers.get('cache-control'),'no-store');
  const archive=await post('accounts/archive',{id,revision:state.revision});assert.equal(archive.status,200);assert.equal((await post('accounts/secret',{id})).status,400);
  assert.equal((await fetch(origin+'/account-messages.js')).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Registro de venta y edición de ficha conservan la opción explícita de renovación',async()=>{
 const store=new MemoryStore();
 await store.operation({...sale,renewability:'yes'},'sale-renewal');
 const account=store.state.accounts[0];
 assert.equal(account.renewability,'yes');
 saveAccount(store.state,{...form,id:account.id},secret);
 assert.equal(account.renewability,'yes');
 saveAccount(store.state,{...form,id:account.id,renewability:'no'},secret);
 assert.equal(publicAccount(account).renewability,'no');
 assert.throws(()=>saveAccount(store.state,{...form,id:account.id,renewability:'inventado'},secret),/renovación/);
});
