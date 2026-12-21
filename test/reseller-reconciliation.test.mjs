import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {MemoryStore,Store,today} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {validateBackup} from '../src/validation.mjs';

const path='/api/resellers/reconcile';
const credentials={username:'admin',password:'admin-test-only-completely-fake'};
const resellerPassword='test-reseller-pass-only-fake';

async function setup(store){
 await store.init();
 const temp=makeServer(store,{origin:'http://127.0.0.1',password:credentials.password,secret:'test-secret-not-used-in-production-12345678',hqWorker:false});
 await new Promise(resolve=>temp.listen(0,'127.0.0.1',resolve));
 const port=temp.address().port;await new Promise(resolve=>temp.close(resolve));
 const origin='http://127.0.0.1:'+port,server=makeServer(store,{origin,password:credentials.password,secret:'test-secret-not-used-in-production-12345678',hqWorker:false});
 await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
 async function session(login){
  let cookie='';
  async function request(route,payload,method=payload===undefined?'GET':'POST'){
   const r=await fetch(origin+route,{method,headers:{Origin:origin,'Content-Type':'application/json','X-Jacare-Request':'1',Cookie:cookie},body:payload===undefined?undefined:JSON.stringify(payload)});
   if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
   return {status:r.status,data:await r.json()};
  }
  if(login)assert.equal((await request('/api/login',login)).status,200);
  return request;
 }
 return {session,close:()=>new Promise(resolve=>server.close(resolve))};
}
const get=(req,id)=>req(path+'?id='+id);
const recognize=id=>({id,mode:'recognize',confirmReceived:true,confirmNotPreviouslyRecorded:true,expectedCentralSaleCents:2900,expectedSupplierCostCents:2500});
const row=(reseller,overrides={})=>({
 id:randomUUID(),resellerId:reseller,resellerName:'Demo',product:'Netflix',serviceType:'Perfil',date:today(),status:'reported',
 retailCents:4000,wholesaleCents:2700,supplierCostCents:2500,centralSaleCents:2900,providerId:'gudfy',
 createdAt:new Date().toISOString(),createdBy:reseller,original:{},...overrides,
});
for(const storeName of ['memory','postgres']){
 test('Conciliación de revendedores: autenticación, idempotencia y reparto sin modificar caja · '+storeName,async()=>{
  const db=storeName==='postgres'?new PGlite():null;
  if(db)await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const store=db?new Store({query,connect:async()=>({query,release(){}})}):new MemoryStore();
  const app=await setup(store);
  try{
   const noAuth=await app.session(),admin=await app.session(credentials);
   const {data:{id:reseller}}=await admin('/api/users/save',{username:'demo',name:'Prueba',password:resellerPassword});
   const seller=await app.session({username:'demo',password:resellerPassword});
   const r=row(reseller);await store.createResellerSale(r);
   const assetsBefore=await store.read(),before=await admin('/api/finance-budget');
   assert.equal((await get(noAuth,r.id)).status,401);
   assert.equal((await get(seller,r.id)).status,403);
   assert.equal((await seller(path,recognize(r.id))).status,403);
   assert.equal((await get(admin,r.id)).data.canRecognize,true);
   assert.equal((await admin(path,{...recognize(r.id),confirmReceived:false})).status,400);
   assert.equal((await admin(path,{...recognize(r.id),confirmNotPreviouslyRecorded:false})).status,400);
   assert.equal((await admin(path,{...recognize(r.id),expectedSupplierCostCents:2400})).status,409);
   const first=await admin(path,recognize(r.id));assert.equal(first.status,200,JSON.stringify(first.data));
   assert.equal(first.data.status,'recognized');
   const retry=await admin(path,recognize(r.id));assert.equal(retry.data.operationId,first.data.operationId);
   const assetsAfter=await store.read(),ops=await store.allOperations();
   assert.equal(ops.length,1);assert.deepEqual(ops[0].entries,[]);assert.equal(ops[0].profitBOB,'4.000000');
   assert.deepEqual(assetsAfter.wallets,assetsBefore.wallets);
   assert.deepEqual(assetsAfter.clients,assetsBefore.clients);
   assert.deepEqual(assetsAfter.accounts,assetsBefore.accounts);
   const amendment=await admin('/api/reseller-sales/'+r.id,{centralSaleBs:30},'PATCH');
   assert.equal(amendment.status,400);assert.match(amendment.data.error,/ya está contabilizado/);
   const after=(await admin('/api/finance-budget?history=1&resellers=1')).data;
   assert.equal(after.resellerReferences[0].id,r.id);
   assert.equal(after.budget.salary.allocatedBs-before.data.budget.salary.allocatedBs,1.6);
   assert.equal(after.history[0].source,'reseller');
   for(const [k,v] of Object.entries({salary:1.6,expansion:1.2,guarantees:.8,marketing:.4}))assert.equal(after.history[0].contributions[k],v);
   validateBackup(await store.backup());
   assert.equal((await admin('/api/operation',{key:'reseller-reverse-test',command:{type:'reversal',targetId:first.data.operationId,rate:'13',note:'Prueba'}})).status,200);
   assert.equal((await get(admin,r.id)).data.status,'voided');
   assert.equal((await admin(path,recognize(r.id))).status,409);
   assert.equal((await admin('/api/finance-budget')).data.budget.salary.allocatedBs,before.data.budget.salary.allocatedBs);
   await store.resetCapital({id:'admin'});
   assert.equal((await get(admin,r.id)).data.status,'voided');
   assert.equal((await admin(path,recognize(r.id))).status,409);
  }finally{await app.close();if(db)await db.close();}
 });
}
test('Vincular venta ya registrada no vuelve a sumar ganancia y bloquea doble vínculo',async()=>{
 const store=new MemoryStore(),app=await setup(store);
 try{
  const admin=await app.session(credentials);
  const {data:{id:reseller}}=await admin('/api/users/save',{username:'demo',name:'Prueba',password:resellerPassword});
  const sale=row(reseller),second=row(reseller);
  await store.createResellerSale(sale);await store.createResellerSale(second);
  const canonical=await admin('/api/operation',{key:'test-existing',command:{type:'sale',historical:true,saleDate:today(),providerId:'gudfy',destinationId:'bank',cost:'25',costCurrency:'BOB',received:'29',product:'Netflix Perfil',client:{name:'Cliente prueba'},rate:'13'}});
  assert.equal(canonical.status,200,JSON.stringify(canonical.data));
  const preview=await get(admin,sale.id);
  assert.equal(preview.data.canRecognize,false);
  assert.equal(preview.data.candidates[0].id,canonical.data.id);
  assert.equal((await admin(path,recognize(sale.id))).status,409);
  const input={...recognize(sale.id),mode:'link',centralOperationId:canonical.data.id};
  assert.equal((await admin(path,input)).data.status,'linked');
  assert.equal((await admin(path,input)).data.status,'linked');
  assert.equal((await admin(path,{...input,id:second.id})).status,409);
  assert.equal((await store.allOperations()).length,1);
  const view=(await admin('/api/finance-budget?history=1')).data;
  assert.equal(view.history[0].source,'reseller');assert.equal(view.budget.salary.allocatedBs,1.6);
  validateBackup(await store.backup());
 }finally{await app.close();}
});
