import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';
import {STREAMZONE_ROUTE} from '../src/streamzone.mjs';

test('StreamZone: clave cifrada, solo catálogo, webhook con token y nueva lectura autenticada',async t=>{
  const store=new MemoryStore();
  store.state.providers.push({id:'private-streamzone',name:'StreamZone'});
  const wallets=structuredClone(store.state.wallets);
  const key='sz_live_test_fixture_only_abcd12345678';
  let merchantStock=12,denied=false;const requests=[];
  const origin='http://127.0.0.1';
  const cfg={origin,password:'synthetic-streamzone-test-password',secret:'synthetic-streamzone-secret-for-tests',
    integrationResolver:async host=>{assert.equal(host,'streamzone.app');return [{address:'1.1.1.1',family:4}];},
    streamZoneDebounceMs:0,streamZoneCooldownMs:0,catalogSyncStreamzoneProbe:true,catalogSyncToken:'scheduler-test-authorization-32-characters',
    streamZoneFetch:async (url,req)=>{
      requests.push([url.toString(),req.method,req.headers.Authorization]);
      return denied?new Response('{}',{status:401}):Response.json({ok:true,products:[
        {id:'remote-1',name:'Netflix Premium',priceUSD:3.46,durationDays:30,stockAvailable:merchantStock,inStock:merchantStock>0}
      ]});
    }};
  const server=makeServer(store,cfg);await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const base=origin+':'+server.address().port,call=(path,opts)=>fetch(base+path,opts);
  const post=(path,data,extra={})=>call(path,{method:'POST',headers:{origin,'content-type':'application/json','x-jacare-request':'1',...extra},body:JSON.stringify(data)});
  assert.equal((await call('/api/integrations/streamzone/status')).status,401);
  const login=await post('/api/login',{username:'admin',password:cfg.password});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  denied=true;
  assert.equal((await post('/api/integrations/streamzone/setup',{apiKey:key},{cookie})).status,401);
  assert.equal(store.state.providers.at(-1).apiConnection,undefined);
  denied=false;
  assert.deepEqual(await (await post('/api/integrations/streamzone/setup',{apiKey:key},{cookie})).json(),{ok:true,count:1});
  const p=()=>store.state.providers.find(p=>p.id==='private-streamzone');
  assert.equal(p().scan.candidates[0].duration,30);
  assert.equal(p().scan.candidates[0].price,'3.46');
  assert.equal(p().scan.candidates[0].stock,'12');
  assert.doesNotMatch(JSON.stringify(store.state),new RegExp(key));
  const status=await (await call('/api/integrations/streamzone/status',{headers:{cookie}})).json();
  assert.equal(status.connected,true);
  assert.equal((await post(STREAMZONE_ROUTE+'a'.repeat(43),{event:'stock.status'})).status,404);
  const webhook=new URL(status.webhookUrl).pathname;
  assert.equal((await post(webhook,{event:'ping'})).status,200);
  assert.equal(requests.length,2);
  merchantStock=0;
  assert.deepEqual(await (await post(webhook,{event:'stock.status',data:{stock:999999}})).json(),{ok:true,queued:true});
  for(let i=0;i<30&&p().scan.candidates[0].stock!=='0';i++)await sleep(10);
  assert.equal(p().scan.candidates[0].stock,'0');
  assert.equal(requests.length,3);
  assert.ok(requests.every(([url,method,h])=>url==='https://streamzone.app/api/v1/catalog'&&method==='GET'&&h==='Bearer '+key));
  const previous=await store.read();
  const probeCall=(authorized=true)=>call('/api/internal/catalog-sync',{method:'POST',headers:authorized?{authorization:'Bearer '+cfg.catalogSyncToken}:{}});
  assert.equal((await probeCall(false)).status,401);
  const probe=await (await probeCall()).json();
  assert.deepEqual(probe,{ok:true,providers:[{provider:'StreamZone',status:'success',products:1,withQuantity:1}]});
  assert.equal(requests.length,4);
  assert.deepEqual(await store.read(),previous);
  denied=true;
  assert.deepEqual(await (await probeCall()).json(),{ok:false,providers:[{provider:'StreamZone',status:'authentication'}]});
  assert.deepEqual(await store.read(),previous);
  assert.deepEqual(store.state.wallets,wallets);
});
