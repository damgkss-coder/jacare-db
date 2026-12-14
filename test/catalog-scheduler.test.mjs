import test from 'node:test';
import assert from 'node:assert/strict';
import { makeServer } from '../src/server.mjs';
import { MemoryStore } from '../src/store.mjs';
import { sealIntegrationSecret } from '../src/integration-secrets.mjs';
import { recordCatalog, publicConnections } from '../src/provider-connection.mjs';
import { offerAvailability, OFFER_FRESHNESS_MS } from '../src/offer-availability.mjs';
import { CATALOG_INTERVAL_MS, runCatalogScheduler } from '../src/catalog-scheduler.mjs';

const secret='local-test-session-secret-only-'+'z'.repeat(32);
const schedulerToken='local-test-schedule-only-'+'x'.repeat(32);
const apiKey='upstream-secret-test-only';
const password='local-test-password-only';
const origin='http://localhost';
const route='/api/internal/catalog-sync';

function addProvider(state,name,id,options={}) {
  const version=options.version||'2026-12-01T00:00:00.000Z',apiId='api-'+id;
  state.settings.integrations??={providers:{}};
  state.settings.integrations.providers[apiId]={id:apiId,name,baseUrl:'https://'+id+'.example',
    productPath:'/inventory',balancePath:'/wallet-balance',authMode:'bearer',updatedAt:version,
    secret:sealIntegrationSecret(apiKey,secret),mapping:{id:'id',name:'name',stock:'qty',price:'retail',currencyMode:'USD'}};
  const provider={id,name};
  recordCatalog(provider,{kind:'generic',id:apiId},version,{candidates:[
    {sourceId:'zero',stock:12,product:'Zero real',price:'8',currency:'USD'},
    {sourceId:'gap',stock:12,product:'Missing count',price:'8',currency:'USD'},
    {sourceId:'same-label-other-id',stock:12,product:'Unrelated name',price:'8',currency:'USD'}],balance:{amount:'19'}},new Date(Date.now()-3_600_000));
  state.providers.push(provider);
  state.offers.push(...['zero','gap','server-dupe','same-label-other-id'].map(sourceId=>({id:id+'-'+sourceId,product:'Unrelated name',providerId:id,price:'7',stock:101,sourceId})));
  if(options.duplicate)state.offers.push({id:id+'-extra',providerId:id,sourceId:'server-dupe'});
  return provider;
}

const results=[
  {id:'zero',name:'Zero real',retail:'10.5',qty:0},
  {id:'gap',name:'Missing count',retail:'2',qty:false},
  {id:'server-dupe',name:'Duplicate source',retail:1,qty:45},
  {id:'server-dupe',name:'Duplicate source',retail:1,qty:117},
  {id:'different-id',name:'Unrelated name',retail:'2',qty:240}
];
const connection=(state,p)=>publicConnections([p],state.settings.integrations,{},true)[0].apiConnection;
const fixture=async()=>{
  const store=new MemoryStore();
  await store.change('fixture',null,s=>{addProvider(s,'Zoom Store','zoom',{duplicate:true});addProvider(s,'Optimus Prime Shop','optimus');addProvider(s,'Otro servidor','other');});
  return store;
};
const goodFetch=(_url,_init)=>Response.json({products:results});
const cfg={origin,password,secret,catalogSyncToken:schedulerToken,integrationResolver:async()=>[{address:'8.8.8.8'}],catalogSyncFetch:goodFetch};

test('HTTP scheduler opt-in, authorization, scopes and exact quantity in the actual admin catalog',async()=>{
  const store=await fixture(),calls=[];
  const server=makeServer(store,{...cfg,catalogSyncFetch:(url,init)=>{calls.push({url,init});return goodFetch(url,init);}});
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    const headers={Authorization:'Bearer '+schedulerToken};
    const post=(options={})=>fetch(base+route,{method:'POST',...options});
    assert.equal((await fetch(base+route,{headers})).status,405);
    assert.equal((await post()).status,401);
    assert.equal((await post({headers:{Authorization:'Bearer '+'w'.repeat(40)}})).status,401);
    assert.equal((await post({headers:{...headers,origin}})).status,403);
    assert.equal((await post({headers,body:JSON.stringify({provider:'other'})})).status,400);
    assert.equal(calls.length,0);
    const matched=await post({headers});
    assert.equal(matched.status,200);
    assert.deepEqual(await matched.json(),{ok:true,providers:[
      {provider:'Zoom Store',status:'success',matched:2,withQuantity:1},
      {provider:'Optimus Prime Shop',status:'success',matched:2,withQuantity:1}]});
    assert.deepEqual(calls.map(c=>c.url.href).sort(),['https://optimus.example/inventory','https://zoom.example/inventory']);
    for(const c of calls){assert.equal(c.init.method,'GET');assert.equal(c.init.headers.Authorization,'Bearer '+apiKey);}
    const login=await fetch(base+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json','x-jacare-request':'1'},body:JSON.stringify({username:'admin',password})});
    const state=await fetch(base+'/api/state',{headers:{Cookie:login.headers.get('set-cookie').split(';')[0]}}).then(r=>r.json());
    const p=state.providers.find(p=>p.id==='zoom');
    assert.equal(p.catalogSchedule,undefined);
    assert.equal(p.apiConnection.scheduler.status,'success');
    assert.equal(p.scan.candidates[0].stock,12); // no rewrite of manually imported version
    assert.equal(p.apiConnection.balance.amount,'19');
    const zero=state.offers.find(o=>o.id==='zoom-zero');
    assert.deepEqual({status:zero.availability.status,quantity:zero.availability.stock,observedPrice:zero.availability.price,storedPrice:zero.price,storedQuantity:zero.stock},
      {status:'out_of_stock',quantity:0,observedPrice:'10.5',storedPrice:'7',storedQuantity:101});
    const unknown=state.offers.find(o=>o.id==='zoom-gap').availability;
    assert.equal(unknown.status,'pending');assert.equal(unknown.stock,null);
    for(const id of ['zoom-server-dupe','optimus-server-dupe','zoom-same-label-other-id'])
      assert.equal(state.offers.find(o=>o.id===id).availability.stock,null);
    assert.doesNotMatch(JSON.stringify(state),new RegExp(apiKey+'|'+schedulerToken));
    const duplicate=await post({headers}).then(r=>r.json());
    assert.ok(duplicate.ok&&duplicate.providers.every(x=>x.status==='duplicate'));
    assert.equal(calls.length,2);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Missing scheduler token disables endpoint, even when other auth is configured',async()=>{
  const store=await fixture(),server=makeServer(store,{...cfg,catalogSyncToken:'short',importToken:schedulerToken,catalogSyncFetch:()=>assert.fail('upstream was contacted')});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    assert.equal((await fetch(base+route,{method:'POST',headers:{Authorization:'Bearer '+schedulerToken}})).status,401);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Parallel/restarted callers cannot run the same durable slot twice; failed or empty reads preserve observations',async()=>{
  const store=await fixture();
  const started=new Date(Date.now()-30_000);
  let moment=started,calls=0,attempt=0;
  const sync={...cfg,catalogSyncNow:()=>moment,catalogSyncFetch:(url,init)=>{
    calls++;
    if(attempt===1)return url.hostname==='zoom.example'?Response.json({products:[]}):Response.json({}, {status:429});
    if(attempt===2)return Response.json({products:[{id:'zero',name:'Default zero',qty:2}]});
    return goodFetch(url,init);
  }};
  const state0=await store.read();
  const runs=await Promise.all([runCatalogScheduler(store,sync),runCatalogScheduler(store,sync)]);
  assert.equal(calls,2);
  assert.equal(runs.flatMap(r=>r.providers).filter(x=>x.status==='duplicate').length,2);
  const prior=await store.read();
  assert.equal(prior.revision,state0.revision+2);
  assert.deepEqual(prior.wallets,state0.wallets);
  assert.deepEqual(prior.inventory,state0.inventory);
  assert.deepEqual(prior.offers,state0.offers);
  assert.deepEqual(prior.shop,state0.shop);
  assert.equal(prior.operationCount,0);
  const initial=p=>prior.providers.find(x=>x.id===p).catalogSchedule;
  attempt=1;moment=new Date(+started+CATALOG_INTERVAL_MS);
  const failed=await runCatalogScheduler(store,sync);
  assert.equal(failed.ok,false);
  assert.deepEqual(failed.providers,[{provider:'Zoom Store',status:'invalid_response'},{provider:'Optimus Prime Shop',status:'rate_limited'}]);
  const stale=await store.read();
  for(const id of ['zoom','optimus']){
    const p=stale.providers.find(x=>x.id===id),o=stale.offers.find(o=>o.id===id+'-zero');
    assert.deepEqual(p.catalogSchedule.observations,initial(id).observations);
    assert.equal(p.catalogSchedule.lastSyncedAt,initial(id).lastSyncedAt);
    const dated=offerAvailability(o,p,connection(stale,p),moment);
    assert.equal(dated.status,'disconnected');assert.equal(dated.stock,0);assert.equal(dated.lastObservedAt,started.toISOString());
  }
  attempt=2;moment=new Date(+started+2*CATALOG_INTERVAL_MS);
  const recovered=await runCatalogScheduler(store,sync);
  assert.ok(recovered.ok);
  const fresh=await store.read(),p=fresh.providers.find(x=>x.id==='zoom'),o=fresh.offers.find(o=>o.id==='zoom-zero');
  assert.equal(offerAvailability(o,p,connection(fresh,p),moment).stock,2);
  assert.equal(offerAvailability(o,p,connection(fresh,p),new Date(+moment+OFFER_FRESHNESS_MS+1)).status,'stale');
});

test('Changed settings or absent verified pilot links cannot apply refreshed rows',async()=>{
  const store=await fixture();
  await store.change('fixture',null,s=>s.providers.find(x=>x.id==='optimus').archived=true);
  const result=await runCatalogScheduler(store,{...cfg,catalogSyncFetch:async()=>{
    await store.change('rotate',null,s=>s.settings.integrations.providers['api-zoom'].updatedAt='rotation');
    return goodFetch();
  }});
  assert.equal(result.ok,false);
  assert.deepEqual(result.providers,[{provider:'Optimus Prime Shop',status:'not_ready'},{provider:'Zoom Store',status:'configuration_changed'}]);
  const s=await store.read(),p=s.providers.find(p=>p.id==='zoom');
  assert.equal(p.catalogSchedule.observations,undefined);
  assert.equal(connection(s,p).scheduler,null);
});

test('Modo ampliado: todos los conectores autorizados, sin inferir stock ni tocar ofertas, inventario o precios',async()=>{
  const store=await fixture(), checked=new Date();
  await store.change('fixture-expanded',null,s=>{
    const stream=addProvider(s,'StreamZone','streamzone');
    const cfg=s.settings.integrations.providers[stream.apiConnection.id];
    cfg.name='Nombre de la integración'; // El vínculo guardado es por ID y versión.
    s.offers=s.offers.filter(o=>o.providerId!=='streamzone'); // Cubre también un catálogo todavía sin importar.
    const version='2026-12-01T00:00:00.000Z';
    s.settings.integrations.canboso={updatedAt:version,secret:sealIntegrationSecret(apiKey,secret)};
    const p={id:'canboso-linked',name:'Canboso confirmado'};
    recordCatalog(p,{kind:'canboso',id:'canboso'},version,{candidates:[{sourceId:'cb1',stock:3,product:'Video',price:'3',currency:'USD'}]},new Date(+checked-1000));
    s.providers.push(p,{id:'without-feed-demo',name:'Solo manual'},{id:'archived-api-demo',name:'Archivado',archived:true});
    s.offers.push({id:'canboso-offer',providerId:p.id,sourceId:'cb1',product:'Video',price:'7'});
  });
  const before=await store.read(),seen=[];
  const options={...cfg,catalogSyncAllProviders:true,catalogSyncNow:()=>checked,catalogSyncFetch:(u,req)=>{
    seen.push(u.hostname);assert.equal(req.method,'GET');
    assert.doesNotMatch(u.pathname,/balance|purchase|order/);
    if(u.hostname==='optimus.example')return new Response('{}',{status:401});
    if(u.hostname==='canboso.com')return Response.json({products:[{_id:'cb1',name:'Video',usdPricing:'3',stats:{available:0}}]});
    return goodFetch(u,req);
  }};
  const result=await runCatalogScheduler(store,options);
  assert.ok(result.ok);
  assert.deepEqual(seen.sort(),['canboso.com','optimus.example','other.example','streamzone.example','zoom.example']);
  const states=Object.fromEntries(result.providers.map(x=>[x.provider,x.status]));
  assert.equal(states.StreamZone,'success');assert.equal(states['Otro servidor'],'success');
  assert.equal(states['Solo manual'],'manual_or_feed_required');assert.equal(states.Archivado,undefined);
  assert.equal(states['Optimus Prime Shop'],'authentication');
  const after=await store.read(),p=after.providers.find(x=>x.id==='streamzone');
  assert.equal(p.catalogSchedule.productCount,3);
  const admin=publicConnections([p],after.settings.integrations,{},true)[0];
  const seller=publicConnections([p],after.settings.integrations,{},false)[0];
  assert.equal(admin.scan.candidates.some(x=>x.sourceId==='different-id'),true);
  assert.equal(seller.scan.candidates.some(x=>x.sourceId==='different-id'),false);
  assert.equal(seller.catalogSchedule,undefined);
  const canboso=after.providers.find(x=>x.id==='canboso-linked');
  assert.equal(offerAvailability(after.offers.find(x=>x.id==='canboso-offer'),canboso,connection(after,canboso),checked).stock,0);
  for(const key of ['wallets','inventory','offers','shop','operationCount'])assert.deepEqual(after[key],before[key]);
  assert.ok((await runCatalogScheduler(store,options)).ok);
  assert.equal(seen.length,5);
});

test('una revisión a demanda puede consultar a los 15 minutos sin duplicar peticiones seguidas',async()=>{
  const store=await fixture();
  let now=Date.parse('2026-12-14T21:11:00.000Z'),calls=0;
  const config={...cfg,catalogSyncNow:()=>new Date(now),catalogSyncFetch:(...args)=>{calls++;return goodFetch(...args);}};
  await runCatalogScheduler(store,config);
  assert.equal(calls,2);
  now+=15*60*1000;
  await runCatalogScheduler(store,config);
  assert.equal(calls,2);
  await runCatalogScheduler(store,config,{manual:true});
  assert.equal(calls,4);
  await runCatalogScheduler(store,config,{manual:true});
  assert.equal(calls,4);
});
