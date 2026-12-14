import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogReview, nextCatalogReview, requestCatalogReview } from '../src/catalog-review.mjs';
import { MemoryStore } from '../src/store.mjs';
import { makeServer } from '../src/server.mjs';

const now=Date.parse('2026-12-14T21:26:00Z');
const recent='2026-12-14T21:11:00.000Z';
const old='2026-12-14T19:11:00.000Z';
const token='github_pat_'+'z'.repeat(32);
const actor={id:'admin'};
test('catálogo: 45 minutos al próximo turno; cero, desconocido y datos viejos no se confunden',()=>{
  assert.equal(nextCatalogReview(now),'2026-12-14T22:11:00.000Z');
  assert.equal(nextCatalogReview(Date.parse(recent)),'2026-12-14T22:11:00.000Z');
  const data=catalogReview([
    {id:'a',name:'API',apiConnection:{scheduler:{lastSyncedAt:recent,status:'success'}},scan:{source:'api',checkedAt:recent,candidates:[
      {product:'A',price:'50000',currency:'VND',stock:'0',guarantee:'7 días',duration:1,unit:'meses'},
      {product:'B',price:'',stock:'',guarantee:'Por confirmar'},
      {product:'C',stock:'5',explicitAvailability:'out_of_stock'}]}},
    {id:'w',name:'Web',browserCatalog:{checkedAt:old,status:'partial',rows:[{variant:'D',seller:'Tienda',price:'5.00',priceSymbol:'Bs',stock:3,lastSeenAt:old}]}},
    {id:'n',name:'Sin acceso',browserCatalog:{checkedAt:recent,status:'needs_access',rows:[]}},
    {id:'x',name:'Archiva',archived:true}
  ],null,{catalogDispatchToken:token},now);
  assert.equal(data.latest,recent);assert.equal(data.dispatchEnabled,true);
  const [a,w,n]=data.providers;
  assert.deepEqual([a.status,w.status,n.status],['recent','historical','needs_access']);
  assert.equal(a.rows[0].stock,0);assert.equal(a.rows[0].terms,'7 días');assert.equal(a.rows[0].price,'50000');
  assert.equal(a.rows[1].stock,null);assert.equal(a.rows[1].price,null);assert.equal(a.rows[1].terms,'');
  assert.equal(a.rows[2].stock,null);assert.equal(w.rows[0].fresh,false);
  assert.doesNotMatch(JSON.stringify(data),/github_pat_/);
});

test('botón: despacho fijo, secreto solo servidor y reserva contra clics simultáneos',async()=>{
  const store=new MemoryStore();
  const before=await store.read();
  let calls=0;
  const opts={catalogDispatchToken:token,catalogDispatchNow:()=>now,catalogDispatchFetch:async(url,init)=>{
    calls++;
    assert.equal(url,'https://api.github.com/repos/damgkss-coder/jacare-db/actions/workflows/catalog-sync.yml/dispatches');
    assert.strictEqual(init.redirect,'error');assert.strictEqual(init.method,'POST');
    assert.deepEqual(JSON.parse(init.body),{ref:'main'});
    assert.equal(init.headers.authorization,'Bearer '+token);
    return Response.json({workflow_run_id:259,html_url:'https://other.example'});
  }};
  const results=await Promise.all([requestCatalogReview(store,opts,actor),requestCatalogReview(store,opts,actor)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[202,429]);assert.equal(calls,1);
  assert.deepEqual(results.find(r=>r.status===202).body,{ok:true,status:'queued',runId:259});
  assert.equal((await requestCatalogReview(store,{},actor)).status,503);
  const after=await store.read();
  assert.deepEqual(after.wallets,before.wallets);assert.deepEqual(after.offers,before.offers);
  assert.deepEqual(after.operations,before.operations);assert.doesNotMatch(JSON.stringify(after.catalogDispatch),/github_pat_/);
  const failed=await requestCatalogReview(new MemoryStore(),{...opts,catalogDispatchFetch:async()=>{throw Error('sensitive upstream error');}},actor);
  assert.equal(failed.status,503);assert.doesNotMatch(failed.body.error,/sensitive/);
});

test('rutas privadas: sesión y origen requeridos; sin secreto no se despacha',async()=>{
  const origin='http://localhost',password='catalog-local-test-password';
  const server=makeServer(new MemoryStore(),{origin,password,secret:'test-session-only-'+'x'.repeat(40)});
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  const base='http://127.0.0.1:'+server.address().port;
  const headers={origin,'content-type':'application/json','x-jacare-request':'1'};
  try{
    assert.equal((await fetch(base+'/api/catalog-review')).status,401);
    const login=await fetch(base+'/api/login',{method:'POST',headers,body:JSON.stringify({username:'admin',password})});
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const resp=await fetch(base+'/api/catalog-review',{headers:{cookie}});
    assert.equal(resp.status,200);assert.equal((await resp.json()).dispatchEnabled,false);
    const post=(body,h={})=>fetch(base+'/api/catalog-review/run',{method:'POST',body:JSON.stringify(body),headers:{...headers,cookie,...h}});
    assert.equal((await post({}, {origin:'https://elsewhere.example'})).status,403);
    assert.equal((await post({ref:'not-main'})).status,400);
    assert.equal((await post({})).status,503);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
