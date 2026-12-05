import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogError, providerBalance, publicConnections, recordCatalog, recordPublicCatalog } from '../src/provider-connection.mjs';
import { offerAvailability, OFFER_FRESHNESS_MS, projectOfferAvailability } from '../src/offer-availability.mjs';
import { normalizeCanbosoProduct } from '../src/canboso.mjs';
import { makeServer } from '../src/server.mjs';
import { MemoryStore } from '../src/store.mjs';

const now = new Date('2026-11-15T14:00:00Z');
const after = ms=>new Date(+now+ms);
const link={kind:'generic',id:'fixture-api'};
const integrations={providers:{[link.id]:{name:'Prueba',updatedAt:'v1',secret:'secret fixture'}}};
const candidate=(sourceId,stock,extra={})=>({sourceId,stock,price:'2.40',currency:'USD',...extra});
const offer=(sourceId,pid='p')=>({providerId:pid,sourceId,stock:555});
const status=(p,o,date=now,conn=p.apiConnection)=>offerAvailability(o,p,conn,date).status;

test('API: una coincidencia exacta, fresca y explícita no altera stock propio ni cantidades antiguas',()=>{
  const p={id:'p'},o=offer('1');
  recordCatalog(p,link,'v1',{candidates:[candidate('1',2),candidate('0','0'),candidate('none',null),candidate('a',true),
    candidate('b',' '),candidate('c',[]),candidate('dupe',2),candidate('dupe',0),candidate('closed',null,{explicitAvailability:'unavailable'}),
    candidate('conflict',2,{explicitAvailability:'out_of_stock'})]},now);
  const av=offerAvailability(o,p,p.apiConnection,now);
  assert.deepEqual(av,{status:'available',stock:2,checkedAt:now.toISOString(),lastObservedAt:now.toISOString(),price:'2.40',currency:'USD',source:'api'});
  assert.equal(o.stock,555);
  assert.equal(status(p,offer('0')),'out_of_stock');
  assert.equal(status(p,offer('closed')),'unavailable');
  for(const id of ['none','a','b','c','dupe','conflict','no existe'])assert.equal(status(p,offer(id)),'pending',id);
  assert.equal(status(p,o,after(OFFER_FRESHNESS_MS+1)),'stale');
  assert.equal(status(p,offer('0'),after(OFFER_FRESHNESS_MS+1)),'stale');
  assert.equal(status(p,o,after(-1)),'stale');
  assert.equal(p.apiConnection.availableProductCount,1);
  assert.equal(normalizeCanbosoProduct({id:'native',stats:{available:false}}).stock,'');
  assert.equal(normalizeCanbosoProduct({id:'native',stats:{available:'  '}}).stock,'');
});

test('API: errores diferencian autenticación de datos viejos y no sobrescriben el último catálogo',()=>{
  const p={id:'p'};
  const connections=(int=integrations,admin=true)=>publicConnections([p],int,{},admin)[0];
  recordCatalog(p,link,'v1',{candidates:[candidate('1',3)],balance:{balance:'29.2500',currency:'USDT',apiKey:'Nunca sale'}},now);
  const obs=p.apiObservation,scan=p.scan;
  assert.deepEqual(connections().apiConnection.balance,{amount:'29.2500',currency:'USDT'});
  assert.equal(connections().apiConnection.balanceCheckedAt,now.toISOString());
  assert.equal(connections().apiConnection.authStatus,'verified');
  assert.equal('apiObservation' in connections(),false);
  assert.equal(connections(integrations,false).apiConnection,undefined);
  recordCatalog(p,{kind:'generic',id:'extra'},'v0',{error:'network'},after(2000));
  assert.equal(p.apiConnection.id,link.id);
  recordCatalog(p,link,'v1',{error:catalogError(Object.assign(new Error('no debe salir'),{status:401}))},after(2000));
  assert.equal(p.apiObservation,obs);
  assert.equal(p.scan,scan);
  const projection=connections().apiConnection;
  assert.equal(projection.authStatus,'rejected');
  assert.equal(projection.lastError,'authentication');
  assert.equal(projection.lastSyncedAt,now.toISOString());
  assert.doesNotMatch(JSON.stringify(projection),/no debe salir|Nunca sale|secret fixture/);
  const av=offerAvailability(offer('1'),p,projection,after(2000));
  assert.equal(av.status,'disconnected');
  assert.equal(av.stock,3);
  assert.equal(av.lastObservedAt,now.toISOString());
  const rotated=connections({providers:{[link.id]:{name:'Nueva',updatedAt:'v2',secret:'rotated'}}}).apiConnection;
  assert.equal(rotated.status,'authentication');assert.equal(rotated.authStatus,'pending');assert.equal(rotated.balance,null);
  assert.equal(connections({}).apiConnection.authStatus,'missing');
  assert.deepEqual(providerBalance({balance:0,walletCurrency:'BOB'}),{amount:'0',currency:'BOB'});
  assert.equal(providerBalance({balance:{token:'x'}}),null);
});

test('Web pública: sólo coincidencia exacta con señal explícita, nunca la portada ni una variante ambigua',()=>{
  const p={id:'p',url:'https://shop.example/category'};
  const good='https://shop.example/products/1?variant=8';
  const other='https://shop.example/products/1?variant=9';
  const publicOffer=url=>({providerId:'p',url});
  recordPublicCatalog(p,{status:'public',checkedAt:now.toISOString(),
    candidates:[{url:good,price:'35',currency:'BOB',explicitAvailability:'available'},{url:other,explicitAvailability:'out_of_stock'},
      {url:p.url,stock:'99'},{url:'https://shop.example/ambiguous',stock:'0'},{url:'https://shop.example/ambiguous',stock:'10'},
      {url:'https://shop.example/only-price',price:'44',currency:'BOB'}]});
  assert.equal(status(p,publicOffer(good)),'available');
  assert.equal(status(p,publicOffer(other)),'out_of_stock');
  assert.equal(status(p,publicOffer('https://shop.example/products/1')),'pending');
  assert.equal(status(p,publicOffer(p.url)),'pending');
  assert.equal(status(p,publicOffer('https://shop.example/ambiguous')),'pending');
  const priceOnly=offerAvailability(publicOffer('https://shop.example/only-price'),p,undefined,now);
  assert.equal(priceOnly.status,'pending');assert.equal(priceOnly.price,'44');assert.equal(priceOnly.stock,null);
  const retained=p.publicScan.observations;
  recordPublicCatalog(p,{status:'manual',lastError:'network',checkedAt:after(500).toISOString(),candidates:[]});
  assert.equal(p.publicScan.observations,retained);
  assert.equal(status(p,publicOffer(good),after(500)),'disconnected');
  assert.equal(projectOfferAvailability([publicOffer(good)],[p],[],after(500))[0].availability.lastObservedAt,now.toISOString());
});

test('GET de estado añade observaciones al panel con fixtures aisladas',async()=>{
  const store=new MemoryStore(),secret='a'.repeat(48), password='fixture-password-largo';
  await store.change('fixture:offer-availability',null,state=>{
    const p=state.providers[0];p.url='https://shop.example/catalog';
    const good='https://shop.example/p/1';
    recordPublicCatalog(p,{status:'public',checkedAt:new Date().toISOString(),candidates:[{url:good,price:'50',currency:'BOB',stock:'2'}]});
    state.offers.push({id:'availability-fixture',providerId:p.id,product:'Servicio prueba',url:good,stock:17});
  });
  const server=makeServer(store,{origin:'http://localhost',secret,password,demo:true});
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  try{
    const url='http://127.0.0.1:'+server.address().port;
    const login=await fetch(url+'/api/login',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json','x-jacare-request':'1'},body:JSON.stringify({username:'admin',password})});
    assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const state=await fetch(url+'/api/state',{headers:{cookie}}).then(r=>r.json());
    const o=state.offers.find(x=>x.id==='availability-fixture');
    assert.equal(o.availability.status,'available');assert.equal(o.availability.stock,2);assert.equal(o.stock,17);
    assert.equal(state.providers[0].publicScan.observations,undefined);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
