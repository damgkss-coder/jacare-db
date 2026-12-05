import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore,today} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {publicShopCatalog} from '../src/shop.mjs';
import {makeShopDrafts,saveShopListing,validateRestoredShop} from '../src/shop-admin.mjs';

const acquired={id:'offer-spring',providerId:'tecno',product:'Plan de prueba',variant:'Fuente',sourceId:'supplier-1',price:'1.37',currency:'USD',description:'Información interna',history:[]};
const input={name:'Perfil mensual',service:'Video demo',category:'Streaming',variant:'Perfil',price:'32.00',currency:'BOB',mode:'on_request',offerId:acquired.id,description:'Descripción autorizada',durationText:'30 días',published:true};
function sandbox(now=new Date()){
 const store=new MemoryStore(),s=store.state,p=s.providers.find(x=>x.id==='tecno');
 const checkedAt=now.toISOString();
 p.apiConnection={status:'connected',kind:'generic',id:'fixture-connector',checkedAt,lastSyncedAt:checkedAt};
 p.scan={source:'api',checkedAt,candidates:[{sourceId:'supplier-1',stock:'7'}]};
 s.offers.push({...acquired});s.shop={listings:[]};
 return {store,s,p};
}
const render=(s,now)=>publicShopCatalog({listings:s.shop.listings,inventory:s.inventory,offers:s.offers,providers:s.providers},today(),now);

test('Crear borradores no publica ni copia costo o descripción interna',()=>{
 const {s}=sandbox();
 const result=makeShopDrafts(s,'tecno');assert.ok(result.created>0);
 const draft=s.shop.listings.find(x=>x.offerId===acquired.id);
 assert.equal(draft.published,false);assert.equal(draft.price,'');assert.equal(draft.description,'');
 assert.equal(render(s).listings.length,0);
 assert.equal(makeShopDrafts(s,'tecno').created,0);
 assert.throws(()=>saveShopListing(s,{...input,id:draft.id,price:''}),/precio final/);
});

test('Catálogo real separa inventario propio de observación externa reciente, agotada o vencida',()=>{
 const now=new Date('2026-12-05T12:00:00Z'),{s,p}=sandbox(now);
 saveShopListing(s,input,now);
 let [view]=render(s,now).listings;
 assert.equal(view.availability,'confirmation_required');
 assert.equal(view.price,'32.00');assert.equal(view.service,'Video demo');assert.equal(view.durationText,'30 días');
 assert.doesNotMatch(JSON.stringify(view),/1\.37|tecno|supplier-1|offer-spring|Información interna/);
 p.scan.candidates[0].stock='0';
 assert.equal(render(s,now).listings[0].availability,'unavailable');
 assert.equal(render(s,new Date('2026-12-05T13:01:00Z')).listings[0].availability,'confirmation_required');
 p.apiConnection.status='error';
 assert.equal(render(s,now).listings[0].availability,'confirmation_required');
 s.inventory=[{id:'lote',purchasedAt:today(),expiresAt:today(),slots:[{saleId:null}]}];
 saveShopListing(s,{...input,name:'Inventario real',mode:'stock',inventoryIds:['lote']},now);
 assert.equal(render(s,now).listings.at(-1).availability,'available');
 assert.throws(()=>saveShopListing(s,{...input,name:'Otro',mode:'stock',inventoryIds:['lote']},now),/dos planes/);
 s.inventory[0].slots[0].saleId='sold';
 assert.equal(render(s,now).listings.at(-1).availability,'unavailable');
 p.archived=true;assert.equal(render(s,now).listings.length,1);
 assert.doesNotThrow(()=>validateRestoredShop(undefined));
 assert.doesNotThrow(()=>validateRestoredShop(s.shop));
 assert.throws(()=>validateRestoredShop({listings:[{...s.shop.listings[0],price:'malo'}]}),/inválida/);
});

test('HTTP del catálogo: administrador puede editar, vendedor no; los borradores no se sirven',async t=>{
 const {store}=sandbox(),password='contrasena-fixture-de-jacare';
 const cfg={origin:'http://127.0.0.1',password,secret:'fixture-secret-32-characters-or-more',shopEnabled:true};
 const server=makeServer(store,cfg);
 await new Promise(done=>server.listen(0,'127.0.0.1',done));cfg.origin+=':'+server.address().port;
 t.after(()=>new Promise(done=>server.close(done)));
 const req=(route,body,cookie)=>fetch(cfg.origin+'/api/'+route,{method:body===undefined?'GET':'POST',
   headers:{Origin:cfg.origin,'Content-Type':'application/json','X-Jacare-Request':'1',...(cookie?{Cookie:cookie}:{})},
   body:body===undefined?undefined:JSON.stringify(body)});
 assert.equal((await req('shop/admin')).status,401);
 const a=await req('login',{username:'admin',password}),cookie=a.headers.get('set-cookie').split(';')[0];
 assert.equal((await req('users/save',{username:'lector',name:'Lector de prueba',password},cookie)).status,200);
 const s=await req('login',{username:'lector',password}),seller=s.headers.get('set-cookie').split(';')[0];
 assert.equal((await req('shop/admin',undefined,seller)).status,403);
 assert.equal((await req('shop/admin/listing',{listing:input},seller)).status,403);
 const view=await (await req('shop/admin',undefined,cookie)).json();
 const saved=await req('shop/admin/listing',{listing:{...input,published:false},revision:view.revision},cookie);assert.equal(saved.status,200);
 assert.deepEqual((await (await req('shop/catalog')).json()).listings,[]);
 const listingId=(await saved.json()).id;
 const after=await (await req('shop/admin',undefined,cookie)).json();
 const published=await req('shop/admin/listing',{listing:{...input,id:listingId},revision:after.revision},cookie);
 assert.equal(published.status,200);
 const [publicItem]=(await (await req('shop/catalog')).json()).listings;
 assert.equal(publicItem.price,'32.00');assert.equal(publicItem.availability,'confirmation_required');
 assert.equal((await req('shop/demo/pay',{orderId:'anything'})).status,404);
});

test('HTTP: un catálogo API vinculado genera borradores, nunca fichas públicas ni stock propio',async t=>{
 const {store,s,p}=sandbox(),g=p.apiConnection,scan=p.scan;
 const observed={...scan.candidates[0],product:'Producto de API',variant:'ID supplier-1',guarantee:'Por confirmar',currency:'USD',price:'2.00',unit:'pendiente'};
 scan.candidates=[observed];
 g.version='fixture-version';s.settings.integrations={providers:{[g.id]:{id:g.id,name:'API ficticia',secret:'opaque-fixture',updatedAt:g.version}}};
 const cfg={origin:'http://127.0.0.1',password:'contrasena-tests-api-shop',secret:'testing-shop-sync-secret-32-or-more',shopEnabled:true};
 const server=makeServer(store,cfg);await new Promise(done=>server.listen(0,'127.0.0.1',done));
 cfg.origin+=':'+server.address().port;t.after(()=>new Promise(done=>server.close(done)));
 let cookie='';const request=async(route,body)=>fetch(cfg.origin+'/api/'+route,{method:body===undefined?'GET':'POST',
   headers:{Origin:cfg.origin,'Content-Type':'application/json','X-Jacare-Request':'1',...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const auth=await request('login',{username:'admin',password:cfg.password});cookie=auth.headers.get('set-cookie').split(';')[0];
 const initial=await (await request('shop/admin')).json();
 const prepared=await request('shop/admin/drafts',{providerId:p.id,revision:initial.revision,fromApi:true});
 assert.equal(prepared.status,200,await prepared.text());
 const after=await (await request('shop/admin')).json();const linked=after.listings.find(l=>l.offerId===acquired.id);
 assert.equal(linked.published,false);assert.equal(linked.price,'');assert.equal(linked.mode,'on_request');
 assert.deepEqual((await (await request('shop/catalog')).json()).listings,[]);
 await store.change('fake:stale',null,s2=>{const q=s2.providers.find(x=>x.id===p.id);
   q.scan.checkedAt='2020-01-01T00:00:00Z';q.apiConnection.lastSyncedAt=q.scan.checkedAt;});
 const stale=await (await request('shop/admin')).json();
 const rejected=await request('shop/admin/drafts',{providerId:p.id,revision:stale.revision,fromApi:true});
 assert.equal(rejected.status,400);assert.match((await rejected.json()).error,/Actualiza la API/);
});
