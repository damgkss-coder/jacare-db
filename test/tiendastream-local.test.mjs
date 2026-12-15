import test from 'node:test';
import assert from 'node:assert/strict';
import {issueTecnoReader,receiveTecnoReader,revokeTecnoReader} from '../src/tecno-local.mjs';
import {validateBrowserBatch} from '../src/browser-collector.mjs';
import {catalogUrl,allowedRead,parseCard,readTienda} from '../scripts/browser-bot/tiendastream-reader.mjs';

const origin='https://tiendastream.com';
const card={title:'CAPCUT PRUEBA',price:'$ 3.12 USD',soldOut:true,href:origin+'/product/capcut-prueba/'};

test('Tienda Stream acepta precios explícitos USD y no presume stock',()=>{
  assert.equal(parseCard(card).stock,0);
  assert.equal(parseCard({...card,soldOut:false}).availability,'unknown');
  assert.equal(parseCard({...card,soldOut:false}).stock,null);
  assert.equal(parseCard({...card,price:'$ 3.12 USD $ 2.00 USD'}),null);
  assert.equal(parseCard({...card,price:'$ 3.12 COP'}),null);
  assert.equal(catalogUrl('/shop/page/2/'),origin+'/shop/page/2/');
  assert.equal(allowedRead(origin+'/shop/?elx_cur=usd_us','GET','document'),true);
  assert.equal(allowedRead(origin+'/wp-content/theme/site.js?ver=2','GET','script'),true);
  assert.equal(allowedRead(origin+'/wp-content/theme/site.js','POST','script'),false);
  assert.equal(allowedRead(origin+'/shop/?add-to-cart=1','GET','document'),false);
  for(const path of ['/shop/?add-to-cart=1','/my-account/woo-wallet/','//elsewhere.test/shop/','/shop/page/100/','/checkout/'])assert.equal(catalogUrl(path),null);
});

test('Tienda Stream pagina el catálogo y para ante un bloqueo sin reintentar',async()=>{
  let url,visits=[];
  const page={goto:async p=>{url=p;visits.push(p);return {ok:()=>true};},url:()=>url,
    locator:()=>({first:()=>({waitFor:async()=>{}})}),
    evaluate:async()=>url.endsWith('/page/2/')?{cards:[card],next:null}:{cards:[{...card,title:'PRIME PRUEBA',soldOut:false,href:origin+'/product/prime-prueba/'}],next:origin+'/shop/page/2/'}};
  const batch=await readTienda(page);
  assert.equal(batch.rows.length,2);
  assert.deepEqual(visits,[origin+'/shop/',origin+'/shop/page/2/']);
  url=origin+'/shop/';visits=[];
  assert.equal((await readTienda(page,{reuse:true})).rows.length,2);
  assert.deepEqual(visits,[origin+'/shop/page/2/']);
  let attempts=0;page.goto=async()=>{attempts++;return {ok:()=>false,status:()=>403};};
  await assert.rejects(()=>readTienda(page),/HTTP 403/);
  assert.equal(attempts,1);
});

test('Tienda Stream y Tecno tienen códigos independientes y no afectan ventas ni saldo',()=>{
  const state={providers:[{name:'Tienda Stream'},{name:'tecnostreaming'}],wallets:[{amount:3}],operations:[],offers:[]};
  const now=Date.now();
  const tecno=issueTecnoReader(state,now);
  const tienda=issueTecnoReader(state,now,'tiendastream');
  assert.match(tienda.token,/^jts_[\w-]{43}$/);
  assert.ok(!JSON.stringify(state).includes(tienda.token));
  const batch=validateBrowserBatch({source:'tiendastream',checkedAt:new Date(now).toISOString(),status:'success',rows:[parseCard(card)]},now);
  const receive=(code,report=batch)=>receiveTecnoReader(state,'Bearer '+code,report,now,'tiendastream');
  assert.throws(()=>receive(tecno.token),{readerStatus:401});
  assert.throws(()=>receive(tienda.token,{...batch,source:'tecno'}),{readerStatus:403});
  assert.equal(receive(tienda.token).count,1);
  assert.equal(state.providers[0].browserCatalog.rows[0].price,'3.12');
  assert.equal(state.providers[1].browserCatalog,undefined);
  assert.deepEqual(state.wallets,[{amount:3}]);assert.deepEqual(state.operations,[]);assert.deepEqual(state.offers,[]);
  revokeTecnoReader(state,'tiendastream');
  assert.ok(state.tecnoLocalReader);
  assert.throws(()=>receive(tienda.token),{readerStatus:401});
});

import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';
const password='tienda-local-test-password';
const makeBatch=()=>({source:'tiendastream',checkedAt:new Date().toISOString(),status:'success',rows:[{...parseCard(card),price:'1.65'}]});

test('lector local: vinculación privada, verificación por fuente y revocación',async()=>{
  const store=new MemoryStore();
  await store.change("fixture:tienda",null,s=>{s.providers.push({id:"tienda-test",name:"Tienda Stream",type:"Web"});});
  const origin='http://localhost';
  const server=makeServer(store,{origin,password,secret:'test-tiendastream-local-session-only-'+'x'.repeat(40)});
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  try{
    const base='http://127.0.0.1:'+server.address().port, adminHeaders={origin,'content-type':'application/json','x-jacare-request':'1'};
    const doPair=(mode,cookie)=>fetch(base+'/api/catalog-review/tiendastream-pair',{method:'POST',headers:{...adminHeaders,...(cookie?{cookie}:{})},body:JSON.stringify({mode})});
    assert.equal((await doPair('issue')).status,401);
    const login=await fetch(base+'/api/login',{method:'POST',headers:adminHeaders,body:JSON.stringify({username:'admin',password})});
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const first=await store.read();
    const issue=await doPair('issue',cookie);assert.equal(issue.status,200);
    const {token,expiresAt}=await issue.json();
    assert.match(token,/^jts_[\w-]{43}$/);
    assert.ok(Date.parse(expiresAt)>Date.now());
    const verifier=await store.readTecnoLocalReader("tiendastream");
    assert.match(verifier.hash,/^[0-9a-f]{64}$/);assert.ok(!JSON.stringify(verifier).includes(token));
    const read=path=>fetch(base+path,{headers:{cookie}}).then(r=>r.json());
    assert.equal((await read('/api/state')).tiendaLocalReader,undefined);
    assert.equal((await read('/api/backup')).state.tiendaLocalReader,undefined);
    const preview=await read('/api/catalog-review');
    assert.deepEqual(preview.tiendaReader,{active:true,expiresAt,lastReceivedAt:null});
    assert.ok(!JSON.stringify(preview).includes(verifier.hash));
    const post=(payload,key=token,extra={})=>fetch(base+'/api/internal/tiendastream-local',{method:'POST',
      headers:{authorization:'Bearer '+key,'content-type':'application/json',...extra},body:JSON.stringify(payload)});
    assert.equal((await post(makeBatch(),'jts_'+'a'.repeat(43))).status,401);
    assert.equal((await post(makeBatch(),token,{origin})).status,403);
    assert.equal((await post({...makeBatch(),source:'aflixa',rows:[],status:'read_error'})).status,403);
    const batch=makeBatch();
    const receipt=await post(batch);
    assert.equal(receipt.status,200);assert.deepEqual(await receipt.json(),{ok:true,count:1});
    assert.equal((await post(batch)).status,429);
    const published=await read('/api/catalog-review');
    assert.ok(published.tiendaReader.lastReceivedAt);
    const candidate=published.providers.flatMap(p=>p.rows).find(r=>r.product===batch.rows[0].variant);
    assert.equal(candidate.price,'1.65');assert.equal(candidate.stock,0);
    assert.equal((await doPair('revoke',cookie)).status,200);
    assert.equal((await post(batch)).status,401);
    assert.equal((await read('/api/catalog-review')).tiendaReader.active,false);
    const last=await store.read();
    for(const k of ['wallets','operations','offers','accounts','shop'])assert.deepEqual(last[k],first[k]);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

