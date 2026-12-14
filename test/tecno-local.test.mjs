import test from 'node:test';
import assert from 'node:assert/strict';
import {issueTecnoReader,receiveTecnoReader,tecnoReaderStatus} from '../src/tecno-local.mjs';
import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';

const origin='http://localhost',password='tecno-local-test-password';
const makeBatch=()=>({source:'tecno',checkedAt:new Date().toISOString(),status:'partial',
  rows:[{variant:'Tecno prueba · Perfil 1 mes',seller:'Tecno',stock:0,price:'1.65',priceSymbol:'$',availability:'out_of_stock',delivery:'A pedido'}]});

test('lector local: vinculación privada, verificación por fuente y revocación',async()=>{
  const store=new MemoryStore();
  await store.change("fixture:tecno",null,s=>{s.providers.find(p=>p.name==="TecnoStream").name="tecnostreaming";});
  const server=makeServer(store,{origin,password,secret:'test-tecno-local-session-only-'+'x'.repeat(40)});
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  try{
    const base='http://127.0.0.1:'+server.address().port, adminHeaders={origin,'content-type':'application/json','x-jacare-request':'1'};
    const doPair=(mode,cookie)=>fetch(base+'/api/catalog-review/tecno-pair',{method:'POST',headers:{...adminHeaders,...(cookie?{cookie}:{})},body:JSON.stringify({mode})});
    assert.equal((await doPair('issue')).status,401);
    const login=await fetch(base+'/api/login',{method:'POST',headers:adminHeaders,body:JSON.stringify({username:'admin',password})});
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const first=await store.read();
    const issue=await doPair('issue',cookie);assert.equal(issue.status,200);
    const {token,expiresAt}=await issue.json();
    assert.match(token,/^jct_[\w-]{43}$/);
    assert.ok(Date.parse(expiresAt)>Date.now());
    const verifier=await store.readTecnoLocalReader();
    assert.match(verifier.hash,/^[0-9a-f]{64}$/);assert.ok(!JSON.stringify(verifier).includes(token));
    const read=path=>fetch(base+path,{headers:{cookie}}).then(r=>r.json());
    assert.equal((await read('/api/state')).tecnoLocalReader,undefined);
    const preview=await read('/api/catalog-review');
    assert.deepEqual(preview.tecnoReader,{active:true,expiresAt,lastReceivedAt:null});
    assert.ok(!JSON.stringify(preview).includes(verifier.hash));
    const post=(payload,key=token,extra={})=>fetch(base+'/api/internal/tecno-local',{method:'POST',
      headers:{authorization:'Bearer '+key,'content-type':'application/json',...extra},body:JSON.stringify(payload)});
    assert.equal((await post(makeBatch(),'jct_'+'a'.repeat(43))).status,401);
    assert.equal((await post(makeBatch(),token,{origin})).status,403);
    assert.equal((await post({...makeBatch(),source:'aflixa',rows:[],status:'read_error'})).status,403);
    const batch=makeBatch();
    const receipt=await post(batch);
    assert.equal(receipt.status,200);assert.deepEqual(await receipt.json(),{ok:true,count:1});
    assert.equal((await post(batch)).status,429);
    const published=await read('/api/catalog-review');
    assert.ok(published.tecnoReader.lastReceivedAt);
    const candidate=published.providers.flatMap(p=>p.rows).find(r=>r.product===batch.rows[0].variant);
    assert.equal(candidate.price,'1.65');assert.equal(candidate.stock,0);
    assert.equal((await doPair('revoke',cookie)).status,200);
    assert.equal((await post(batch)).status,401);
    assert.equal((await read('/api/catalog-review')).tecnoReader.active,false);
    const last=await store.read();
    for(const k of ['wallets','operations','offers','accounts','shop'])assert.deepEqual(last[k],first[k]);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('lector local: el código vence y no admite reetiquetar datos pasados',async()=>{
  const store=new MemoryStore();
  await store.change("fixture:tecno",null,s=>{s.providers.find(p=>p.name==="TecnoStream").name="tecnostreaming";});
  const state=await store.read(),now=Date.now();
  const pair=issueTecnoReader(state,now);
  const authorization='Bearer '+pair.token;
  const report=makeBatch();
  assert.throws(()=>receiveTecnoReader(state,authorization,{...report,checkedAt:new Date(now-20*60000).toISOString()},now),/no es reciente/);
  const expiration=Date.parse(pair.expiresAt);
  assert.equal(tecnoReaderStatus(state.tecnoLocalReader,expiration).active,false);
  assert.throws(()=>receiveTecnoReader(state,authorization,report,expiration),/vencido/);
});
