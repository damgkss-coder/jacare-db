import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {makeServer} from '../src/server.mjs';

test('HQ and catalog pause rejects all automatic reads before touching the database',async()=>{
  let reads=0;
  const store=new Proxy({}, {get(){return async()=>{reads++;throw Error('unexpected database access');};}});
  const server=makeServer(store,{origin:'http://127.0.0.1',secret:'synthetic-test-secret-only-32-characters',password:'synthetic-test-password',hqEnabled:false,catalogEnabled:false});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  try{
    let r=await fetch(base+'/hq');assert.equal(r.status,200);assert.match(await r.text(),/HQ pausado/);
    r=await fetch(base+'/health');assert.equal(r.status,200);
    r=await fetch(base+'/');assert.equal(r.status,200);
    for(const [path,method,code] of [
      ['/api/hq','GET','hq_paused'],['/api/telegram/webhook','POST','hq_paused'],
      ['/api/catalog-review','GET','catalog_paused'],['/api/catalog-review/run','POST','catalog_paused'],
      ['/api/service-portal','GET','catalog_paused'],['/api/internal/catalog-sync','POST','catalog_paused'],
      ['/api/internal/browser-catalog','POST','catalog_paused'],['/api/internal/tecno-local','POST','catalog_paused'],
      ['/api/internal/tiendastream-local','POST','catalog_paused'],['/api/webhooks/streamzone/test','POST','catalog_paused'],
      ['/api/integrations/generic/sync','POST','catalog_paused'],['/api/canboso/sync','POST','catalog_paused']
    ]){
      r=await fetch(base+path,{method});assert.equal(r.status,503,path);assert.equal((await r.json()).code,code,path);
    }
    assert.equal(reads,0);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
