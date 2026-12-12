import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mergeSupplierComparison,supplierComparisonView} from '../src/supplier-comparison.mjs';
import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';
import {hashPassword} from '../src/users.mjs';

const item=(fields={})=>({supplier:'tecno',sourceId:'sku1',product:'Spotify',variant:'Individual 1 mes',unit:'meses',duration:1,currency:'USD',price:1.99,observedAt:'2026-12-12',url:'https://tecnoplataformas.com/producto/synthetic',description:'PRIVATE-FIXTURE',matchKey:'Individual asignada',...fields});
const sky=(fields={})=>item({supplier:'sky',url:'https://www.skystreaming.com.pe/busqueda?q=spotify',...fields});
const payload=(...offers)=>({version:1,offers});
test('only documented equivalent plans and denominated prices get compared',()=>{
  const {dataset}=mergeSupplierComparison(null,payload(item(),sky({price:2.35,unit:'dias',duration:30}),sky({sourceId:'sku2',matchKey:'cuenta propia',price:4,currency:'PEN'}),sky({sourceId:'sku3',matchKey:''})));
  const out=supplierComparisonView(dataset);
  assert.equal(out.rows.length,3);
  assert.equal(new Set(out.rows.map(r=>r.productTermKey)).size,1);
  const same=out.rows.find(r=>r.state==='both');
  assert.equal(same.tecno[0].priceBob,25.87);
  assert.equal(same.sky[0].priceBob,30.55);
  assert.equal(out.rows.find(r=>r.sky[0]?.currency==='PEN').sky[0].priceBob,null);
});
test('rejects malformed dates, sensitive/foreign links, duplicated rows; does not regress newer observations',()=>{
  for(const patch of [
    {observedAt:'2026-02-30'},
    {url:'https://tecnoplataformas.com/home?token=hidden'},
    {url:'https://other.example/listing'},
    {price:'NaN'},
  ])assert.throws(()=>mergeSupplierComparison(null,payload(item(patch))));
  assert.throws(()=>mergeSupplierComparison(null,payload(item(),item())),/repite/);
  const {dataset}=mergeSupplierComparison(null,payload(item()));
  const later=mergeSupplierComparison(dataset,payload(item({observedAt:'2026-12-11',price:23})));
  assert.equal(later.stale,1);
  assert.equal(later.dataset.offers[0].price,1.99);
  assert.equal(mergeSupplierComparison(dataset,payload(item({observedAt:null}))).stale,1);
  assert.equal(mergeSupplierComparison(null,payload(item({observedAt:null}))).dataset.offers[0].observedAt,null);
});
test('admin shell and comparison data are private; upload requires same-origin',async t=>{
  const store=new MemoryStore();
  const server=makeServer(store,{origin:'http://127.0.0.1',secret:'synthetic-test-session-secret-123456',password:'synthetic-test-password-1234'});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const post=(path,body,cookie,origin='http://127.0.0.1')=>fetch(base+path,{method:'POST',headers:{origin,'x-jacare-request':'1','content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  const path='/api/supplier-comparison';
  assert.equal((await fetch(base+path)).status,401);
  assert.equal((await fetch(base+path+'/view')).status,401);
  const login=await post('/api/login',{username:'admin',password:'synthetic-test-password-1234'});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await post(path,payload(item()),cookie,'https://example.org')).status,403);
  const saved=await post(path,payload(item(),sky()),cookie);
  assert.equal(saved.status,200);
  assert.equal((await saved.json()).inserted,2);
  const view=await fetch(base+path+'/view',{headers:{cookie}});
  assert.equal(view.status,200);assert.match(await view.text(),/Comparador de proveedores/);
  const comparison=await fetch(base+path,{headers:{cookie}});
  assert.equal(comparison.status,200);assert.match(await comparison.text(),/PRIVATE-FIXTURE/);
  await store.createUser({id:'fixture-seller',username:'seller',name:'Seller Test',role:'seller',passwordHash:hashPassword('synthetic-password-999')});
  const seller=await post('/api/login',{username:'seller',password:'synthetic-password-999'});
  assert.equal(seller.status,200);
  const sellerCookie=seller.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(base+path,{headers:{cookie:sellerCookie}})).status,403);
  assert.equal((await fetch(base+path+'/view',{headers:{cookie:sellerCookie}})).status,403);
  assert.equal((await post(path,payload(item()),sellerCookie)).status,403);
  const sellerState=await fetch(base+'/api/state',{headers:{cookie:sellerCookie}});
  assert.equal(sellerState.status,200);
  assert.doesNotMatch(await sellerState.text(),/PRIVATE-FIXTURE|supplierComparison/);
  const baseState=await fetch(base+'/api/state',{headers:{cookie}});
  assert.doesNotMatch(await baseState.text(),/PRIVATE-FIXTURE|supplierComparison/);
  assert.equal((await fetch(base+'/supplier-comparison.js')).status,200);
});
