import test from 'node:test';
import assert from 'node:assert/strict';
import {publicShopCatalog} from '../src/shop.mjs';
import {makeServer} from '../src/server.mjs';
import {MemoryStore,Store} from '../src/store.mjs';
import {PGlite} from '@electric-sql/pglite';

const stock={id:'demo-stock',name:'Servicio Sintético',category:'Video',variant:'Un mes',description:'Texto deliberadamente público.',currency:'BOB',price:'39.00',mode:'stock',published:true,inventoryIds:['active','expired','future','cancelled'],providerId:'internal-provider',cost:'1.00',secret:'SYNTHETIC_NON_PUBLIC'};
const request={...stock,id:'demo-request',mode:'on_request',externalStock:999};
const unavailable={...stock,id:'demo-unavailable',inventoryIds:['expired','future','cancelled','sold','reserved']};
const listings=[stock,request,unavailable,{...stock,id:'draft',published:false},{...stock,id:'no-price',price:''},{...stock,id:'weird-id/2'},{...stock,id:'invalid-mode',mode:'outside'}];
const batch=(id,purchasedAt,expiresAt,slots,extra)=>({id,purchasedAt,expiresAt,slots,...extra});
const inventory=[
  batch('active','2026-12-01','2026-12-03',[{saleId:null,cost:'SECRET_COST'},{saleId:'CONFIDENTIAL_SALE_ID'}]),
  batch('expired','2026-11-01','2026-12-02',[{saleId:null}]),
  batch('future','2026-12-04','2026-12-10',[{saleId:null}]),
  batch('cancelled','2026-11-01','2026-12-10',[{saleId:null}],{cancelled:true}),
  batch('sold','2026-11-01','2026-12-10',[{saleId:'any-sale'}]),
  batch('reserved','2026-11-01','2026-12-10',[{saleId:null,reserved:true}])
];

test('la proyección de tienda separa stock propio, falta de stock y pedido provisional',()=>{
  const value=publicShopCatalog({listings,inventory},'2026-12-03');
  assert.deepEqual(value.listings.map(({id,availability})=>[id,availability]),[
    ['demo-stock','available'],['demo-request','confirmation_required'],['demo-unavailable','unavailable']
  ]);
  assert.deepEqual(Object.keys(value.listings[0]).sort(),['id','name','category','variant','description','price','currency','mode','availability','units'].sort());
  assert.deepEqual(value.listings[0],{
    id:'demo-stock',name:'Servicio Sintético',category:'Video',variant:'Un mes',description:'Texto deliberadamente público.',
    price:'39.00',currency:'BOB',mode:'stock',availability:'available',units:1
  });
  // Sin stock propio no hay unidades que mostrar; el pedido provisional nunca las declara.
  assert.equal(value.listings[1].units,undefined);assert.equal(value.listings[2].units,0);
  assert.deepEqual(publicShopCatalog({offers:[stock],inventory},'2026-12-03'),{listings:[]});
});

async function boot(t, store, shopEnabled){
  const cfg={origin:'http://127.0.0.1',password:'password-sintetico-123456',secret:'secreto-sintetico-no-se-usa-en-produccion',shopEnabled};
  const server=makeServer(store,cfg);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  cfg.origin+=':'+server.address().port;
  return cfg;
}

test('las rutas de tienda no existen hasta habilitarlas',async(t)=>{
  const store=new MemoryStore(), {origin}=await boot(t,store,undefined);
  for(const p of ['/shop','/shop/','/shop/shop.js','/shop/shop.css','/api/shop/catalog'])
    assert.equal((await fetch(origin+p)).status,404);
  assert.equal((await fetch(origin+'/')).status,200);
  assert.equal((await fetch(origin+'/api/state')).status,401);
});

test('HTTP: vista pública no usa la sesión, no escribe ni publica datos administrativos',async(t)=>{
  const store=new MemoryStore();store.state.shop={listings,privateNotes:'SYNTHETIC_NON_PUBLIC'};
  // No se necesita adquirir ni completar una venta para usar esta prueba.
  store.state.inventory=inventory;
  const {origin,password}=await boot(t,store,true);
  const index=await fetch(origin+'/shop');
  assert.equal(index.status,200);assert.match(await index.text(),/JACARE SHOP/);
  assert.equal((await fetch(origin+'/shop/')).status,200);
  for(const [p,content] of [['/shop/shop.css','text/css'],['/shop/shop.js','text/javascript']]){
    const asset=await fetch(origin+p);assert.equal(asset.status,200);assert.match(asset.headers.get('content-type'),new RegExp(content));
  }
  const anonymous=await fetch(origin+'/api/shop/catalog');
  assert.equal(anonymous.status,200);const data=await anonymous.json();assert.equal(data.listings.length,3);
  assert.doesNotMatch(JSON.stringify(data),/internal-provider|SYNTHETIC_NON_PUBLIC|SECRET_COST|CONFIDENTIAL_SALE_ID/);
  assert.equal((await fetch(origin+'/api/shop/catalog',{method:'POST'})).status,405);
  assert.equal((await fetch(origin+'/api/state')).status,401);
  const auth=await fetch(origin+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Jacare-Request':'1'},body:JSON.stringify({username:'admin',password})});
  assert.equal(auth.status,200);
  const headers={Cookie:auth.headers.get('set-cookie').split(';')[0]};
  assert.deepEqual(await (await fetch(origin+'/api/shop/catalog',{headers})).json(),data);
  const privateState=await (await fetch(origin+'/api/state',{headers})).json();assert.equal(privateState.shop,undefined);
  assert.equal(store.state.revision,0);
});

test('PostgreSQL: selecciona solo listados e inventario sin exigir historial de operaciones',async()=>{
  const db=new PGlite();
  try{
    await db.exec('CREATE TABLE workspace(id integer, data jsonb)');
    await db.query('INSERT INTO workspace (id,data) VALUES (1,$1)',[{shop:{listings,privateNotes:'hidden'},inventory,clients:[{private:'hidden'}]}]);
    const store=new Store(db);
    const projected=await store.readShopCatalog();
    assert.deepEqual(publicShopCatalog(projected,'2026-12-03'),publicShopCatalog({listings,inventory},'2026-12-03'));
    assert.doesNotMatch(JSON.stringify(projected),/SECRET_COST|CONFIDENTIAL_SALE_ID|SYNTHETIC_NON_PUBLIC|privateNotes|internal-provider/);
  }finally{await db.close();}
});

test('interfaz: busca, abre detalles y cambia una selección solo local',async()=>{
  const {parseHTML}=await import('linkedom');
  const {readFile}=await import('node:fs/promises');
  const {document,Event}=parseHTML(await readFile(new URL('../public/shop/index.html',import.meta.url),'utf8'));
  const el=id=>document.getElementById(id);
  const originalFetch=globalThis.fetch;
  const items=publicShopCatalog({listings:[{...stock,description:'<strong>Texto literal</strong>'},{...request,name:'Plan Creativo'}],inventory},'2026-12-03');
  const clicks=(node)=>node.dispatchEvent(new Event('click'));
  let fetchCalls=0;
  try{
    globalThis.document=document;
    globalThis.fetch=async(url,options)=>{fetchCalls++;assert.equal(url,'/api/shop/catalog');assert.equal(options.credentials,'omit');return new Response(JSON.stringify(items));};
    let opened=false;
    el('details').showModal=()=>{opened=true;};
    await import('../public/shop/shop.js');
    assert.equal(el('catalog').querySelectorAll('article').length,2);
    const search=el('search');search.value='sintético';search.dispatchEvent(new Event('input'));
    const visible=el('catalog').querySelectorAll('article');assert.equal(visible.length,1);
    clicks(visible[0].querySelector('button'));assert.equal(opened,true);
    assert.equal(el('details-title').textContent,'Servicio Sintético');
    assert.equal(el('detail-body').querySelector('strong'),null);assert.match(el('detail-body').textContent,/<strong>Texto literal<\/strong>/);
    clicks(visible[0].querySelector('button.add'));assert.match(el('cart').textContent,/Servicio Sintético/);
    clicks(el('cart').querySelector('button'));assert.match(el('cart').textContent,/Aún no añadiste/);
    assert.equal(fetchCalls,1);
  } finally {
    delete globalThis.document;globalThis.fetch=originalFetch;
  }
});

test('previsualización pública: ejemplos aislados y solo fichas expresamente publicadas',async(t)=>{
  const store=new MemoryStore();store.state.shop={listings:[{...stock,id:'draft',published:false}]};
  const initial=structuredClone(store.state);
  const cfg={origin:'http://127.0.0.1',password:'password-sintetico-123456',secret:'secreto-sintetico-no-se-usa-en-produccion',shopEnabled:false,shopPreview:true};
  const server=makeServer(store,cfg);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  cfg.origin+=':'+server.address().port;
  const page=await fetch(cfg.origin+'/shop');
  assert.equal(page.status,200);
  assert.equal(page.headers.get('x-robots-tag'),'noindex, nofollow');
  const read=()=>fetch(cfg.origin+'/api/shop/catalog').then(r=>r.json());
  const examples=await read();
  assert.equal(examples.mode,'preview');
  assert.equal(examples.examples,true);
  assert.equal(examples.listings.length,5);
  assert.ok(examples.listings.every(p=>p.id.startsWith('demo-')));
  assert.doesNotMatch(JSON.stringify(examples),/SYNTHETIC_NON_PUBLIC|Servicio Sintético/);
  assert.equal((await fetch(cfg.origin+'/api/state')).status,401);
  assert.equal((await fetch(cfg.origin+'/api/shop/admin')).status,401);
  for(const p of ['/api/shop/demo/order','/api/shop/demo/pay'])
    assert.equal((await fetch(cfg.origin+p,{method:'POST'})).status,404);
  assert.deepEqual(store.state,initial);
  store.state.shop.listings.push(stock);
  const actual=await read();
  assert.equal(actual.examples,false);
  assert.deepEqual(actual.listings.map(p=>p.id),['demo-stock']);
  assert.doesNotMatch(JSON.stringify(actual),/SYNTHETIC_NON_PUBLIC|internal-provider|draft/);
});
