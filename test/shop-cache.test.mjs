import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {Store} from '../src/store.mjs';
import {publicShopCatalog} from '../src/shop.mjs';
import {cachePublicCatalog} from '../src/shop-cache.mjs';

test('50 visitas simultáneas comparten una consulta; tras caducar no se sirve stock viejo si falla',async()=>{
 let now=0,calls=0,fail=false;
 const catalog=cachePublicCatalog(async()=>{calls++;if(fail)throw Error('database');return {revision:calls};},{ttl:30000,now:()=>now});
 const batch=await Promise.all(Array.from({length:50},()=>catalog()));
 assert.equal(calls,1);
 assert.deepEqual([...new Set(batch)],[{revision:1}]);
 now=29_999;assert.equal((await catalog()).revision,1);
 now=30_000;fail=true;await assert.rejects(catalog(),/database/);
 fail=false;assert.equal((await catalog()).revision,3);
 assert.equal(calls,3);
});

test('Postgres devuelve el mismo catálogo público sin transferir cuentas, costos ni artículos ajenos',async()=>{
 const db=new PGlite();
 try {
  const now=new Date('2026-12-16T20:15:00Z'),date='2026-12-16';
  const base={price:'40',currency:'BOB',published:true};
  const listing1={...base,id:'actual',name:'Perfil propio',mode:'stock',inventoryIds:['b1']};
  const listing2={...base,id:'externo',name:'Pedido externo',mode:'on_request',offerId:'o1'};
  const listings=[listing1,listing2,{...listing1,id:'oculto',published:false}];
  const checkedAt=now.toISOString();
  const providers=[{id:'p1',token:'PRIVATE_TEST',apiConnection:{status:'connected',lastSyncedAt:checkedAt},
   scan:{source:'api',checkedAt,candidates:[{sourceId:'up1',stock:0},{sourceId:'unused',stock:9,raw:'x'.repeat(24000)}]}}];
  const inventory=[{id:'b1',purchasedAt:'2026-12-01',expiresAt:'2026-12-31',slots:[{secret:'PRIVATE_TEST'},{saleId:'INTERNAL_SALE_ID'},{reserved:true}]},
   {id:'unlinked',slots:[{secret:'PRIVATE_TEST'.repeat(1000)}]}];
  const offers=[{id:'o1',providerId:'p1',sourceId:'up1',price:'PRIVATE_TEST'},{id:'unrelated'}];
  await db.exec('CREATE TABLE workspace(id integer, data jsonb)');
  await db.query('INSERT INTO workspace(id,data) VALUES(1,$1)',[{shop:{listings},inventory,offers,providers}]);
  const projected=await new Store(db).readShopCatalog();
  assert.deepEqual(publicShopCatalog(projected,date,now),publicShopCatalog({listings,inventory,offers,providers},date,now));
  const body=JSON.stringify(projected);
  assert.doesNotMatch(body,/PRIVATE_TEST|INTERNAL_SALE_ID|unlinked|unrelated|unused/);
  assert.ok(Buffer.byteLength(body)<Buffer.byteLength(JSON.stringify({listings,inventory,offers,providers}))/10);
 }finally{await db.close();}
});

test('HTTP: cotizar nunca usa el stock guardado para navegar',async t=>{
 const {makeServer}=await import('../src/server.mjs');
 const {MemoryStore}=await import('../src/store.mjs');
 const store=new MemoryStore();
 const listing={id:'netflix-own-month',name:'Netflix Perfil',service:'Netflix',variant:'Perfil',durationText:'30 días',
  published:true,mode:'stock',inventoryIds:['current'],currency:'BOB',price:'45'};
 store.state.shop={listings:[listing]};
 store.state.inventory=[{id:'current',purchasedAt:'2020-01-01',expiresAt:'2099-01-01',slots:[{}]}];
 let loads=0;
 const first=store.readShopOwnStock.bind(store);
 store.readShopOwnStock=()=>{loads++;return first();};
 const server=makeServer(store,{origin:'http://127.0.0.1',secret:'fixture-shop-cache-test-123456-1234567890',
   password:'test-fixture-password',shopPreview:true,shopShowcase:true,shopCacheMs:30000,hqWorker:false});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port;
 const browse=async()=>await (await fetch(url+'/api/shop/catalog')).json();
 const item=d=>d.services.find(s=>s.id==='netflix').plans[0];
 assert.equal(item(await browse()).availability,'available');
 store.state.inventory[0].slots[0].reserved=true;
 assert.equal(item(await browse()).availability,'available');
 assert.equal(loads,1);
 const quote=await fetch(url+'/api/shop/quote',{method:'POST',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({lines:[]})});
 assert.equal(quote.status,200);
 assert.equal(loads,2,'cotizar vuelve a leer inventario, al margen de la copia de navegación');
});
