import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {makeServer} from '../src/server.mjs';
import {PGlite} from '@electric-sql/pglite';
import {MemoryStore,Store} from '../src/store.mjs';
import {shopShowcase} from '../src/shop-showcase.mjs';

const listing={id:'netflix-own-month', name:'Netflix Perfil',service:'Netflix',variant:'Perfil',durationText:'30 días',
 published:true,mode:'stock',inventoryIds:['current'],currency:'BOB',price:'45'};
const projected={...listing, availability:'available'};
const plans=data=>data.services.find(s=>s.id==='netflix').plans;
test('la disponibilidad requiere coincidencia única por servicio, modalidad, duración y precio',()=>{
 const result=ls=>plans(shopShowcase({}, {stockListings:ls}))[0];
 assert.equal(result([projected]).availability,'available');
 assert.equal(result([projected]).delivery,'manual');
 assert.equal(result([{...projected,availability:'unavailable'}]).availability,'unavailable');
 for(const mismatch of [
  [{...projected,mode:'on_request',availability:'confirmation_required'}],
  [{...projected,price:'46'}],[{...projected,currency:'USD'}],
  [{...projected,durationText:'15 días'}],[{...projected, name:'Netflix Cuenta completa',variant:'Cuenta completa'}],
  [projected,{...projected,id:'another'}]
 ])assert.equal(result(mismatch).availability,undefined);
});
test('la vitrina verifica inventario propio sin exponer datos privados ni habilitar un pago',async t=>{
 const store=new MemoryStore();
 store.state.shop={listings:[listing]};
 store.state.inventory=[{id:'current',purchasedAt:'2020-01-01',expiresAt:'2099-01-01',slots:[{credential:'SENSITIVE_FIXTURE'}]}];
 const cfg={origin:'http://127.0.0.1',secret:'test-shop-real-safe-123456-1234567890',password:'test-password-123456',shopPreview:true,shopShowcase:true};
 const server=makeServer(store,cfg);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url=cfg.origin+':'+server.address().port, path=url+'/api/shop/catalog';
 const first=await (await fetch(path)).json();
 assert.equal(plans(first)[0].availability,'available');
 assert.doesNotMatch(JSON.stringify(first),/SENSITIVE_FIXTURE|netflix-own-month|inventoryIds/);
 store.state.inventory[0].slots[0].reserved=true;
 const next=await (await fetch(path)).json();
 assert.equal(plans(next)[0].availability,'unavailable');
 assert.equal((await fetch(url+'/api/shop/demo/order',{method:'POST'})).status,404);
 assert.equal((await fetch(url+'/api/shop/demo/pay',{method:'POST'})).status,404);
});
test('interfaz permite filtrar, agregar y quitar sin guardar datos ni solicitar pagos',async()=>{
 const {document,Event}=parseHTML(await readFile(new URL('../public/shop/showcase/index.html',import.meta.url),'utf8'));
 const orig={document:globalThis.document,fetch:globalThis.fetch,Option:globalThis.Option};
 const get=id=>document.getElementById(id), fire=(el,type='click')=>el.dispatchEvent(new Event(type));
 globalThis.document=document;
 globalThis.Option=function(t,v){const e=document.createElement('option');e.textContent=t;e.value=v;return e;};
 let requests=0;
 globalThis.fetch=async(url,options)=>{
  assert.deepEqual([url,options],['/api/shop/catalog',{credentials:'omit'}]);requests++;
  return new Response(JSON.stringify(shopShowcase({}, {stockListings:[projected]})));
 };
 for(const id of ['detail','cart-dialog'])get(id).showModal=()=>{get(id).open=true;};
 try{
  await import('../public/shop/showcase/shop.js');
  get('in-stock').checked=true;fire(get('in-stock'),'change');
  assert.equal(document.querySelectorAll('.unit').length,1);
  assert.match(get('status').textContent,/1 servicio/);
  fire(document.querySelector('[aria-label="Ver Netflix"]'));
  assert.equal(get('detail').open,true);
  const add=get('plans').querySelector('.plan-actions button');
  assert.equal(add.disabled,false);
  fire(add);assert.equal(get('cart-count').textContent,'1');
  fire(get('cart-open'));assert.equal(get('cart-dialog').open,true);
  assert.match(get('cart-total').textContent,/Bs 45/);
  fire(get('cart-items').querySelector('button'));
  assert.equal(get('cart-count').textContent,'0');assert.equal(requests,1);
  Object.defineProperty(get('delivery'),'value',{value:'instant',configurable:true});fire(get('delivery'),'change');
  assert.match(get('cards').textContent,/No hay planes confirmados/);
 }finally{Object.assign(globalThis,orig);}
});
test('PostgreSQL limita la lectura de stock a lotes ligados, sin credenciales ni costos',async()=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE TABLE workspace(id integer, data jsonb)');
  const batch={id:'current',purchasedAt:'2020-01-01',expiresAt:'2099-01-01',
    slots:[{credential:'PRIVATE_PASS', cost:'PRIVATE_COST',reserved:true},{email:'PRIVATE_EMAIL'}]};
  await db.query('INSERT INTO workspace(id,data) VALUES(1,$1)',[{shop:{listings:[listing,{...listing,id:'hidden',published:false}]},
    inventory:[batch,{...batch,id:'OTHER_BATCH'}],providers:[{token:'PRIVATE_TOKEN'}]}]);
  const store=new Store(db),data=await store.readShopOwnStock();
  assert.equal(data.listings.length,1);assert.equal(data.inventory.length,1);
  assert.equal(data.inventory[0].slots[0].reserved,true);
  assert.equal(data.inventory[0].slots[1].reserved,false);
  assert.doesNotMatch(JSON.stringify(data),/PRIVATE_|OTHER_BATCH/);
 }finally{await db.close();}
});

test('vincula por modalidad exacta: Flujo TV y DGO Liga 1 Max',()=>{
 const make=(service,variant,price,details={})=>({service,name:service,variant,price,durationText:'30 días',
  currency:'BOB',mode:'stock',availability:'available',...details});
 const flujo=make('Flujo TV','Acceso para 3 dispositivos','30');
 const normal=make('DGO','Perfil Liga 1 Max no exclusivo','65');
 const exclusivo=make('DGO','Perfil Liga 1 Max exclusivo','90');
 const states=(stockListings,id)=>shopShowcase({}, {stockListings}).services.find(s=>s.id===id).plans.map(p=>p.availability);
 assert.deepEqual(states([flujo],'flujo-tv'),['available']);
 assert.deepEqual(states([{...flujo,variant:'Acceso para 2 dispositivos'}],'flujo-tv'),[undefined]);
 assert.deepEqual(states([flujo,flujo],'flujo-tv'),[undefined]);
 assert.deepEqual(states([normal,exclusivo],'directv'),['available','available']);
 assert.deepEqual(states([{...normal,price:'90'},exclusivo],'directv'),[undefined,'available']);
 assert.deepEqual(states([normal,{...exclusivo,durationText:'15 días'}],'directv'),['available',undefined]);
 assert.deepEqual(states([normal,{...exclusivo,availability:'unavailable'}],'directv'),['available','unavailable']);
});
