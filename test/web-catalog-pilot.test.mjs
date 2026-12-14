import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore} from '../src/store.mjs';
import {runWebCatalogPilot} from '../src/web-catalog-pilot.mjs';

const fixture=(id,{price='1,50',signal='unknown',count='',duration=1}={})=>
  `<article data-pilot-offer="${id}" data-currency="USD" data-duration="${duration}" data-unit="meses" data-availability="${signal}" data-stock="${count}">
   <span data-field="product">Servicio de prueba</span><span data-field="variant">Perfil ${id}</span><span data-field="price">${price}</span></article>`;

test('Recolector aislado: cinco fichas, lectura repetida y caída sin cambiar inventario ni precio público',async()=>{
  const store=new MemoryStore();
  const providerId=(await store.read()).providers.find(p=>!p.archived).id;
  const ids=['item-1','item-2','item-3','item-4','item-5'];
  const before=await store.read();
  const readCard=id=>fixture(id,{signal:id==='item-1'?'available':'unknown',duration:id==='item-5'?3:1});
  const o={providerId,ids,readCard,now:new Date('2026-12-12T09:07:00Z')};
  assert.deepEqual(await runWebCatalogPilot(store,o),{created:5,changed:0,unchanged:0,stale:0,unread:0});
  o.now=new Date('2026-12-12T09:37:00Z');
  assert.deepEqual(await runWebCatalogPilot(store,o),{created:0,changed:0,unchanged:5,stale:0,unread:0});
  o.now=new Date('2026-12-12T10:07:00Z');
  o.readCard=id=>{if(id==='item-1')throw Error('Caída simulada');return id==='item-2'?fixture(id,{price:'2.20'}):readCard(id);};
  assert.deepEqual(await runWebCatalogPilot(store,o),{created:0,changed:1,unchanged:3,stale:1,unread:0});
  const after=await store.read(),rows=after.webCatalogPilot[providerId];
  assert.equal(Object.keys(rows).length,5);
  assert.equal(rows['item-1'].status,'stale');
  assert.equal(rows['item-1'].observation.stock,null);
  assert.equal(rows['item-1'].observation.availability,'available');
  assert.equal(rows['item-1'].observation.price,'1.50');
  assert.equal(rows['item-1'].lastSuccessfulReadAt,'2026-12-12T09:37:00.000Z');
  assert.equal(rows['item-5'].observation.duration,3);
  for(const k of ['providers','offers','inventory','shop','wallets','operations','accounts'])assert.deepEqual(after[k],before[k]);
});

test('Una ficha ambigua, contradictoria, vacía o con otro ID no crea precio ni stock',async()=>{
  const store=new MemoryStore(),providerId=(await store.read()).providers.find(p=>!p.archived).id;
  const bad={wrong:fixture('otro'),duplicate:fixture('duplicate').repeat(2),conflict:fixture('conflict',{signal:'available',count:'0'}),invalid:fixture('invalid',{price:'Consultar'})};
  const totals=await runWebCatalogPilot(store,{providerId,ids:Object.keys(bad),readCard:id=>bad[id]});
  assert.equal(totals.unread,4);
  for(const row of Object.values((await store.read()).webCatalogPilot[providerId]))assert.equal(row.observation,null);
  await assert.rejects(runWebCatalogPilot(store,{providerId,ids:['wrong','wrong'],readCard:id=>bad[id]}),/inválido/);
  await assert.rejects(runWebCatalogPilot(store,{providerId:'constructor',ids:['wrong'],readCard:id=>bad[id]}),/inválido/);
});

test('Una lectura tardía no pisa una más reciente',async()=>{
  const store=new MemoryStore(),providerId=(await store.read()).providers.find(p=>!p.archived).id;
  const o={providerId,ids:['item'],readCard:()=>fixture('item',{price:'7'}),now:new Date('2026-12-12T09:37:00Z')};
  await runWebCatalogPilot(store,o);
  await runWebCatalogPilot(store,{...o,now:new Date('2026-12-12T09:07:00Z'),readCard:()=>fixture('item',{price:'2'})});
  assert.equal((await store.read()).webCatalogPilot[providerId].item.observation.price,'7');
});
