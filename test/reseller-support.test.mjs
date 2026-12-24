import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {makeServer} from '../src/server.mjs';
import {MemoryStore,Store} from '../src/store.mjs';
import {supportProblemSummary,supportNoticeText} from '../src/reseller-support.mjs';

const path='/api/reseller-support',sales='/api/reseller-sales';
const password='prueba-segura-no-produccion-123';
async function boot(store,config={}){
  const reserve=http.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));
  const port=reserve.address().port,origin='http://127.0.0.1:'+port;await new Promise(r=>reserve.close(r));
  const app=makeServer(store,{origin,password,secret:'reseller-support-test-secret-longer-than-32',hqEnabled:false,catalogEnabled:false,...config});
  await new Promise(r=>app.listen(port,'127.0.0.1',r));
  return {close:()=>new Promise(r=>app.close(r)),async session(username){
    let cookie='';
    const call=async(url,body,headers={},method=body===undefined?'GET':'POST')=>{
      const r=await fetch(origin+url,{method,headers:{Cookie:cookie,Origin:origin,'X-Jacare-Request':'1','Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
      if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
      return {status:r.status,data:await r.json()};
    };
    if(username)assert.equal((await call('/api/login',{username,password})).status,200);
    return call;
  }};
}
async function fixture(app){
  const admin=await app.session('admin');
  for(const username of ['patrick','other'])assert.equal((await admin('/api/users/save',{name:username,username,password})).status,200);
  const seller=await app.session('patrick'),other=await app.session('other');
  const sale={id:randomUUID(),product:'Spotify <demo>',date:'2026-12-16',serviceType:'Perfil',clientName:'Cliente demo',clientPhone:'+59170000000',
    wholesaleBs:27,retailBs:40,accountEmail:'secret-email@example.test',accountPassword:'private-account-secret-test',expiresAt:'2027-01-15'};
  assert.equal((await seller(sales,sale)).status,200);
  return {admin,seller,other,sale};
}
for(const kind of ['memory','postgres']){
 test(kind+': ticket vinculado, Telegram redactado para el dueño, sin contraseñas e idempotencia',async()=>{
   let db,store;const notices=[];
   if(kind==='postgres'){db=new PGlite();await db.waitReady;const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);store=new Store({query,connect:async()=>({query,release(){}})});await store.init();}
   else store=new MemoryStore();
   let savedBeforeNotification=false;
   const app=await boot(store,{telegramToken:'fake-token',telegramOwnerId:'123456',hqTelegramFetch:async(url,opt)=>{
     savedBeforeNotification=(await store.listResellerSupport()).length===1;
     notices.push({url,payload:JSON.parse(opt.body)});return {ok:true,json:async()=>({ok:true})};
   }});
   try{
     const {admin,seller,other,sale}=await fixture(app),anon=await app.session();
     assert.equal((await admin(sales+'/'+sale.id,{providerId:'tecno'},{},'PATCH')).status,200);
     const before=await store.read(),input={id:randomUUID(),saleId:sale.id,message:'Se cerró la cuenta, necesita reactivación. Contraseña: clave-secreta-123 <script> texto libre privado'};
     assert.equal((await anon(path)).status,401);
     assert.equal((await other(path,input)).status,404);
     assert.equal((await admin(path,input)).status,403);
     assert.equal((await seller(path,{...input,providerName:'spoof'})).status,400);
     assert.equal((await seller(path,{...input,message:' '.repeat(3)})).status,400);
     assert.equal((await seller(path,input,{'X-Jacare-Request':'0'})).status,403);
     assert.equal((await seller(path,input,{Origin:'https://ejemplo.test'})).status,403);
     const [a,b]=await Promise.all([seller(path,input),seller(path,input)]);
     assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(Number(a.data.duplicate)+Number(b.data.duplicate),1);
     assert.equal(notices.length,1);assert.equal(savedBeforeNotification,true);
     assert.equal(notices[0].payload.chat_id,'123456');
     assert.ok(notices[0].payload.text.includes(input.id));
     assert.ok(!JSON.stringify(notices).includes(input.message));
     assert.ok(!JSON.stringify(notices).includes('clave-secreta-123'));
     assert.match(notices[0].payload.text,/Tu revendedor patrick necesita soporte con la cuenta de Cliente demo/);
     assert.match(notices[0].payload.text,/Servicio: Spotify <demo> · Perfil/);
     assert.ok(notices[0].payload.text.includes(sale.accountEmail));
     assert.match(notices[0].payload.text,/Distribuidor: TecnoStream/);
     assert.match(notices[0].payload.text,/Problema reportado: Solicita reactivar la cuenta. Reporta cierre de cuenta o sesión./);
     assert.ok(!JSON.stringify(notices).includes(sale.clientPhone));
     assert.ok(!JSON.stringify(notices).includes(sale.accountPassword));
     assert.equal((await seller(path,{...input,message:'cambio'})).status,409);
     assert.equal((await other(path)).data.tickets.length,0);
     const mine=(await seller(path)).data.tickets;assert.equal(mine.length,1);assert.equal(mine[0].notice,'sent');
     assert.equal(mine[0].context.product,sale.product);assert.equal(mine[0].message,input.message);
     assert.ok(!Object.hasOwn(mine[0].context,'providerName'));assert.ok(!Object.hasOwn(mine[0].context,'providerId'));assert.ok(!Object.hasOwn(mine[0].context,'accountId'));
     const visible=(await admin(path)).data.tickets;assert.equal(visible[0].saleId,sale.id);assert.equal(visible[0].context.accountEmail,sale.accountEmail);
     assert.ok(!JSON.stringify(visible).includes(sale.accountPassword));
     assert.equal((await seller(path,input)).data.duplicate,true);assert.equal(notices.length,1);
     assert.deepEqual(await store.read(),before,'no toca caja, inventario ni workspace');
     const edited=await seller(sales+'/'+sale.id,{edit:true,expectedEditVersion:0,accountEmail:'corregido@example.test',retailBs:42},{},'PATCH');
     assert.equal(edited.status,200);assert.equal(edited.data.sale.id,sale.id);
     const still=(await admin(path)).data.tickets[0];
     assert.equal(still.saleId,sale.id);assert.equal(still.context.accountEmail,sale.accountEmail,'mantiene el contexto original');
     const live=(await admin(sales)).data.sales.find(s=>s.id===still.saleId);
     assert.equal(live.accountEmail,'corregido@example.test');assert.equal(live.retailBs,42);
     assert.equal(notices.length,1,'editar no renotifica soporte');
     assert.deepEqual(await store.read(),before,'editar tampoco vuelve a mover caja');

     if(db)assert.equal((await db.query('SELECT count(*)::int AS n FROM reseller_support')).rows[0].n,1);
   }finally{await app.close();if(db)await db.close();}
 });
}
test('Telegram falla o no está configurado: ticket permanece, no reenvío ambiguo',async()=>{
 for(const configured of [false,true]){
  const store=new MemoryStore();let calls=0;
  const app=await boot(store,{telegramToken:configured?'token':'',telegramOwnerId:'123',hqTelegramFetch:async()=>{calls++;throw Error('simulated timeout');}});
  try{
    const {seller,sale,admin}=await fixture(app),input={id:randomUUID(),saleId:sale.id,message:'Un problema'};
    const a=await seller(path,input),b=await seller(path,input);
    assert.equal(a.status,200);assert.equal(a.data.ticket.notice,configured?'unconfirmed':'not_configured');
    assert.equal(b.data.duplicate,true);assert.equal(calls,configured?1:0);
    assert.equal((await admin(path)).data.tickets[0].message,input.message);
  }finally{await app.close();}
 }
});

test('Descripción breve de soporte reconoce motivos sin copiar texto libre ni credenciales',async()=>{
  assert.match(supportProblemSummary('La cuenta está suspendida'),/suspendida o bloqueada/);
  assert.match(supportProblemSummary('No reproduce películas'),/reproducción/);
  assert.match(supportProblemSummary('no entra con mi contraseña XyZ123'),/datos de acceso/);
  assert.match(supportProblemSummary('Necesito reembolso'),/garantía o reembolso/);
  assert.doesNotMatch(supportProblemSummary('detalle raro XyZ123'),/XyZ123/);
  const base={id:randomUUID(),resellerName:'Patrick',message:'La cuenta está bloqueada',context:{product:'Netflix',clientName:'Cliente',accountEmail:'cuenta@example.test',providerId:'p1'}};
  const store={readResellerSaleSuppliers:async()=>({providers:[{id:'p1',name:'Proveedor de prueba'}],accounts:[]})};
  assert.match(await supportNoticeText(store,base),/Distribuidor: Proveedor de prueba/);
  assert.match(await supportNoticeText({}, {...base,context:{product:'Netflix',accountEmail:'malformado'}}),/Correo de la cuenta: No registrado/);
});
