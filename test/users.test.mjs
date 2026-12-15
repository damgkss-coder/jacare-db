import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore,Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {validateBackup} from '../src/validation.mjs';
import {PGlite} from '@electric-sql/pglite';
const secret='secreto-multiusuario-de-prueba-con-mas-de-32-caracteres',adminPass='contrasena-madre-de-prueba-larga';
const sale=(who)=>({type:'sale',providerId:'gudfy',destinationId:'bank',cost:'7',received:'100',quantity:'1',costEvidence:'confirmed',costBOB:'84.35',rate:'13',product:'Servicio de '+who,client:{name:'Cliente de '+who,phone:''}});
async function boot(store,port,extra={}){
 const origin='http://127.0.0.1:'+port,server=makeServer(store,{origin,password:adminPass,secret,aiEnabled:false,...extra});
 await new Promise(r=>server.listen(port,'127.0.0.1',r));
 const session=()=>{let cookie='';const call=(path,b,method)=>fetch(origin+'/api/'+path,{method:method||(b===undefined?'GET':'POST'),headers:{Origin:origin,'Content-Type':'application/json','X-Jacare-Request':'1',Cookie:cookie},body:b===undefined?undefined:JSON.stringify(b)});
  return {call,async login(username,password){const r=await call('login',{username,password});const c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];return r;},json:async(path,b)=>(await call(path,b)).json()};};
 return {session,close:()=>new Promise(r=>server.close(r))};
}
test('Usuario madre crea vendedores; cada vendedor ve solo lo suyo y la madre ve todo',async()=>{
 const store=new MemoryStore(),app=await boot(store,32301);
 try{
  const admin=app.session();assert.equal((await admin.login('admin',adminPass)).status,200);
  assert.equal((await admin.call('users/save',{name:'Ana',username:'ana',password:'clave-de-ana-123'})).status,200);
  assert.equal((await admin.call('users/save',{name:'Beto',username:'beto',password:'clave-de-beto-123'})).status,200);
  assert.equal((await admin.call('users/save',{name:'Otra',username:'ANA',password:'clave-de-ana-123'})).status,400,'usuario duplicado');
  assert.equal((await admin.call('users/save',{name:'Falso',username:'admin',password:'clave-de-ana-123'})).status,400,'usuario reservado');
  assert.equal((await admin.call('users/save',{name:'Corta',username:'corta',password:'corta'})).status,400,'contraseña corta');
  await admin.call('operation',{key:'dep',command:{type:'deposit',walletId:'binance',amount:'100',rate:'13',note:'Capital'}});
  const ana=app.session(),beto=app.session();
  assert.equal((await ana.login('ana','clave-de-ana-123')).status,200);assert.equal((await beto.login('beto','clave-de-beto-123')).status,200);
  assert.equal((await app.session().login('ana','otra-clave-incorrecta')).status,401);
  assert.equal((await ana.call('operation',{key:'a1',command:sale('Ana')})).status,200);
  assert.equal((await beto.call('operation',{key:'b1',command:sale('Beto')})).status,200);
  assert.equal((await beto.call('operation',{key:'b2',command:sale('Beto 2')})).status,200);
  // restricciones del vendedor
  for(const [path,body] of [['backup'],['users'],['reset-capital',{confirm:'RESTABLECER'}],['config',{type:'settings',revision:0,data:{rate:'14'}}],['users/save',{name:'X',username:'xxx',password:'clave-larga-123'}]])
   assert.equal((await ana.call(path,body)).status,403,path);
  assert.equal((await ana.call('operation',{key:'t1',command:{type:'transfer',sourceId:'bank',destinationId:'binance',sent:'1',received:'1',rate:'13'}})).status,403);
  assert.equal((await ana.call('operation',{key:'l1',command:{...sale('Ana'),loanId:'x'}})).status,403);
  // la vista de Ana: solo sus ventas, sin deudas ni saldos del negocio
  const view=await ana.json('state');
  assert.deepEqual(view.operations.map(o=>o.userName),['Ana']);assert.equal(view.me.role,'seller');assert.deepEqual(view.loans,[]);assert.deepEqual(view.users,[]);
  assert.ok(view.wallets.filter(w=>!w.providerId).every(w=>w.balance==='0.000000'));
  assert.deepEqual(view.clients.map(c=>c.name),['Cliente de Ana']);assert.equal(view.accounts.length,1);
  const mine=await ana.json('report');assert.equal(mine.mine.sales,1);
  // Ana no puede abrir credenciales de Beto
  const betoAccount=(await beto.json('state')).accounts[0];
  assert.equal((await ana.call('accounts/secret',{id:betoAccount.id})).status,400);assert.equal((await beto.call('accounts/secret',{id:betoAccount.id})).status,200);
  // la madre ve todo y el reporte por usuario
  const all=await admin.json('state');assert.equal(all.operations.filter(o=>o.type==='sale').length,3);assert.equal(all.users.length,2);
  const board=await admin.json('users');const by=Object.fromEntries(board.users.map(u=>[u.username,u.stats]));
  assert.equal(by.ana.sales,1);assert.equal(by.beto.sales,2);assert.equal(by.beto.profitBOB,'31.300000');
  // anular una venta de Beto resta a Beto, no a la madre
  const betoSale=all.operations.find(o=>o.userName==='Beto');
  assert.equal((await admin.call('operation',{key:'undo',command:{type:'reversal',targetId:betoSale.id,note:'Error',rate:'13'}})).status,200);
  const after=Object.fromEntries((await admin.json('users')).users.map(u=>[u.username,u.stats]));assert.equal(after.beto.sales,1);assert.equal(after.ana.sales,1);
  // desactivar bloquea al instante, incluso con sesión abierta
  const betoId=board.users.find(u=>u.username==='beto').id;
  assert.equal((await admin.call('users/active',{id:betoId,active:false})).status,200);
  assert.equal((await beto.call('state')).status,401);assert.equal((await app.session().login('beto','clave-de-beto-123')).status,401);
  assert.equal((await admin.call('users/active',{id:betoId,active:true})).status,200);assert.equal((await beto.call('state')).status,200);
  // cambio de contraseña propio
  assert.equal((await ana.call('password',{current:'mal',password:'nueva-clave-larga-1'})).status,400);
  assert.equal((await ana.call('password',{current:'clave-de-ana-123',password:'nueva-clave-larga-1'})).status,200);
  assert.equal((await app.session().login('ana','nueva-clave-larga-1')).status,200);
 }finally{await app.close();}
});
test('Login sin usuario sigue entrando como administrador y el límite de intentos usa la IP real tras el proxy',async()=>{
 const app=await boot(new MemoryStore(),32302,{trustProxy:true}),origin='http://127.0.0.1:32302';
 const attempt=(ip,password)=>fetch(origin+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Jacare-Request':'1','X-Forwarded-For':'1.2.3.4, '+ip},body:JSON.stringify({password})});
 try{
  for(let i=0;i<10;i++)assert.equal((await attempt('9.9.9.9','incorrecta')).status,401);
  assert.equal((await attempt('9.9.9.9',adminPass)).status,401,'esa IP queda bloqueada');
  assert.equal((await attempt('8.8.8.8',adminPass)).status,200,'otra IP no se ve afectada');
 }finally{await app.close();}
});
test('Restablecer saldos: capital en cero, operaciones archivadas; clientes y cuentas se conservan (backup válido)',async()=>{
 const store=new MemoryStore(),app=await boot(store,32303);
 try{
  const admin=app.session();await admin.login('admin',adminPass);
  await admin.call('operation',{key:'f',command:{type:'deposit',walletId:'binance',amount:'50',rate:'13',note:'Capital'}});
  await admin.call('operation',{key:'l',command:{type:'loan_receive',walletId:'binance',amount:'7',lender:'A',rate:'13'}});
  await admin.call('operation',{key:'s',command:sale('Madre')});
  const before=await admin.json('state');assert.equal(before.clients.length,1);assert.equal(before.accounts.length,1);
  assert.equal((await admin.call('reset-capital',{})).status,400,'exige confirmación escrita');
  assert.equal((await admin.call('reset-capital',{confirm:'RESTABLECER'})).status,200);
  const after=await admin.json('state');
  assert.ok(after.wallets.every(w=>Number(w.balance)===0));assert.deepEqual(after.loans,[]);assert.equal(after.operations.length,0);assert.equal(after.financeBaseline,null);
  assert.deepEqual(after.clients.map(c=>c.name),['Cliente de Madre']);assert.equal(after.accounts.length,1);assert.equal(after.accounts[0].saleId,before.accounts[0].saleId);
  assert.equal(store.archive.length,3);
  validateBackup(await store.backup());
  // se puede seguir operando desde cero
  assert.equal((await admin.call('operation',{key:'f2',command:{type:'deposit',walletId:'binance',amount:'20',rate:'13',note:'Nuevo capital'}})).status,200);
  validateBackup(await store.backup());
 }finally{await app.close();}
});
test('PostgreSQL: usuarios únicos, lectura por vendedor y restablecer archiva las operaciones en la misma transacción',async()=>{
 const db=new PGlite();await db.waitReady;const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const s=new Store({query,connect:async()=>({query,release(){}})});
 try{
  await s.init();
  await s.createUser({id:'u1',username:'ana',name:'Ana',role:'seller',active:true,passwordHash:'x'});
  await assert.rejects(s.createUser({id:'u2',username:'ana',name:'Otra',role:'seller',active:true,passwordHash:'x'}),/ya existe/);
  assert.equal((await s.getUserByUsername('ana')).name,'Ana');await s.updateUser('u1',u=>({...u,active:false}));assert.equal((await s.getUser('u1')).active,false);
  await s.operation({type:'deposit',walletId:'binance',amount:'100',rate:'13',note:'Capital'},'d',{id:'admin',name:'Administrador'});
  await s.operation(sale('Ana'),'a1',{id:'u1',name:'Ana'});await s.operation(sale('Madre'),'m1',{id:'admin',name:'Administrador'});
  assert.deepEqual((await s.read('u1')).operations.map(o=>o.userName),['Ana']);assert.equal((await s.read('u1')).operationCount,1);assert.equal((await s.read()).operationCount,3);
  const out=await s.resetCapital({id:'admin'});assert.equal(out.archivedOperations,3);
  assert.equal((await s.read()).operationCount,0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM operations_archive')).rows[0].n,3);
  validateBackup(await s.backup());assert.equal((await s.read()).clients.length,2);
 }finally{await db.close();}
});


test('Dos vendedores, el administrador y los lectores funcionan en paralelo',async()=>{
 const store=new MemoryStore(),app=await boot(store,32309);
 await store.change('test:sources',null,s=>{
   s.providers.find(p=>p.name==='TecnoStream').name='tecnostreaming';
   s.providers.push({id:'tienda-fixture',name:'Tienda Stream',type:'Web'});
 });
 try{
  const admin=app.session(),ana=app.session(),beto=app.session();
  assert.equal((await admin.login('admin',adminPass)).status,200);
  for(const username of ['ana','beto']){
    assert.equal((await admin.call('users/save',{name:username,username,password:'clave-'+username+'-de-pruebas'})).status,200);
  }
  assert.equal((await admin.call('operation',{key:'capital-prueba',command:{type:'deposit',walletId:'binance',amount:'100',rate:'13',note:'Capital simulado'}})).status,200);
  const sources=[['tecno','Tecno','$'],['tiendastream','Tienda Stream','USD']];
  const pairs=[];
  for(const [source] of sources){
    const pair=await admin.call('catalog-review/'+source+'-pair',{mode:'issue'});
    assert.equal(pair.status,200);
    pairs.push((await pair.json()).token);
  }
  const logins=await Promise.all([ana.login('ana','clave-ana-de-pruebas'),beto.login('beto','clave-beto-de-pruebas'),admin.call('state')]);
  assert.deepEqual(logins.map(r=>r.status),[200,200,200]);
  const checkedAt=new Date().toISOString();
  const submit=(source,seller,priceSymbol,token)=>fetch('http://127.0.0.1:32309/api/internal/'+source+'-local',{
    method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({source,checkedAt,status:'partial',rows:[{variant:'Servicio simulado',seller,stock:2,price:'1.25',priceSymbol,availability:'available'}]})
  });
  const responses=await Promise.all([ana.call('operation',{key:'ana-paralela',command:sale('Ana')}),
    beto.call('operation',{key:'beto-paralela',command:sale('Beto')}),
    ...sources.map(([source,seller,symbol],i)=>submit(source,seller,symbol,pairs[i])),
    admin.call('report')]);
  assert.deepEqual(responses.map(r=>r.status),[200,200,200,200,200]);
  const [a,b,c]=await Promise.all([ana.json('state'),beto.json('state'),admin.json('state')]);
  assert.deepEqual([a.me.username,b.me.username,c.me.username],['ana','beto','admin']);
  assert.equal(a.operations.filter(o=>o.type==='sale').length,1);
  assert.equal(b.operations.filter(o=>o.type==='sale').length,1);
  assert.equal(c.operations.filter(o=>o.type==='sale').length,2);
  const logout=await ana.call('logout',{});
  assert.equal(logout.status,200);
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await beto.call('state')).status,200);
  assert.equal((await admin.call('state')).status,200);
 }finally{await app.close();}
});
