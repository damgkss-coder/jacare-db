import { strict as assert } from 'node:assert';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { createCatalogSchedulerAuth } from '../src/catalog-scheduler-auth.mjs';

const pair=generateKeyPairSync('rsa',{modulusLength:2048});
const other=generateKeyPairSync('rsa',{modulusLength:2048});
const kid='test-key';
const publicKey={...pair.publicKey.export({format:'jwk'}), kid, alg:'RS256', use:'sig'};
const now=1780000000;
const base={
  iss:'https://token.actions.githubusercontent.com',
  aud:'https://jacare-db.onrender.com/api/internal/catalog-sync',
  repository:'damgkss-coder/jacare-db', repository_id:'1426178930',repository_owner_id:'345002704',
  ref:'refs/heads/main', workflow_ref:'damgkss-coder/jacare-db/.github/workflows/catalog-sync.yml@refs/heads/main',
  sub:'repo:damgkss-coder/jacare-db:ref:refs/heads/main', event_name:'schedule',
  iat:now-5, nbf:now-5, exp:now+295,
};
const e=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(claims={},key=pair.privateKey,header={}) {
  const body=e({alg:'RS256',typ:'JWT',kid,...header})+'.'+e({...base,...claims});
  return 'Bearer '+body+'.'+sign('RSA-SHA256',Buffer.from(body),key).toString('base64url');
}
function setup(options={}) {
  let calls=0;
  let time=now*1000;
  const auth=createCatalogSchedulerAuth({
    githubEnabled:true, clock:()=>time,
    fetcher:async (url,{redirect})=>{
      calls++;
      assert.equal(url,base.iss+'/.well-known/jwks');
      assert.equal(redirect,'error');
      return new Response(JSON.stringify({keys:[publicKey]}),{status:200});
    },
    ...options
  });
  return {auth,get calls(){return calls;},move:ms=>{time+=ms;}};
}
test('scheduler OIDC accepts only signed GitHub tokens for the exact workflow and caches the key',async()=>{
  const t=setup();
  assert.equal(await t.auth(jwt()),true);
  assert.equal(await t.auth(jwt({sub:'repo:damgkss-coder@345002704/jacare-db@1426178930:ref:refs/heads/main'})),true);
  assert.equal(await t.auth(jwt({event_name:'workflow_dispatch'})),true);
  assert.equal(await t.auth(jwt({},other.privateKey)),false);
  assert.equal(t.calls,1);
});
test('scheduler rejects untrusted identifiers, event, subject, audience, branch and time before key fetch',async()=>{
  const t=setup();
  for(const c of [
    {aud:'wrong'}, {iss:'https://example.com'}, {repository_id:'99'},
    {repository_owner_id:'99'},{repository:'other/example'}, {ref:'refs/pull/2/merge'},
    {workflow_ref:base.workflow_ref.replace('catalog-sync','evil')},{sub:'fake'},{sub:'repo:damgkss-coder@345002704/jacare-db@1426178931:ref:refs/heads/main'},
    {event_name:'pull_request'},{exp:now},{iat:now+90},{nbf:now+90},{exp:now+900},
  ]) assert.equal(await t.auth(jwt(c)),false);
  assert.equal(await t.auth(jwt({},pair.privateKey,{alg:'none'})),false);
  assert.equal(await t.auth(jwt({},pair.privateKey,{crit:['jku']})),false);
  assert.equal(await t.auth('Bearer x.y.z'),false);
  assert.equal(await t.auth('Bearer '+'X'.repeat(8200)),false);
  assert.equal(t.calls,0);
});
test('opt-in secret is independent of GitHub, and weak/missing secrets do not authorize',async()=>{
  const secret='Y'.repeat(32);
  const t=setup({githubEnabled:false,token:secret});
  assert.equal(await t.auth('Bearer '+secret),true);
  assert.equal(await t.auth('Bearer '+'X'.repeat(32)),false);
  assert.equal(await t.auth(jwt()),false);
  assert.equal(await setup({githubEnabled:false,token:'password'}).auth('Bearer password'),false);
  assert.equal(t.calls,0);
});
test('unknown signing keys cannot force repeated lookups and key network errors fail closed',async()=>{
  const t=setup();
  for (const missing of ['bad1','bad2','bad3']) assert.equal(await t.auth(jwt({},pair.privateKey,{kid:missing})),false);
  assert.equal(t.calls,1);
  assert.equal(await t.auth(jwt()),true);
  assert.equal(await setup({fetcher:async()=>{throw Error('network');}}).auth(jwt()),false);
});

const browserClaims={environment:'jacare-browser-readonly',sub:'repo:damgkss-coder/jacare-db:environment:jacare-browser-readonly'};
test('el bot de navegador requiere una audiencia diferente del conector original',async()=>{
  const expectedAudience='https://jacare-db.onrender.com/api/internal/browser-catalog';
  assert.equal(await setup({expectedAudience}).auth(jwt()),false);
  assert.equal(await setup({expectedAudience}).auth(jwt({aud:expectedAudience})),false);
  assert.equal(await setup({expectedAudience}).auth(jwt({aud:expectedAudience,...browserClaims})),true);
  assert.equal(await setup({expectedAudience}).auth(jwt({aud:expectedAudience,...browserClaims,ref:'refs/heads/other'})),false);
  assert.equal(await setup().auth(jwt(browserClaims)),false);
  assert.equal(await setup().auth(jwt({aud:expectedAudience})),false);
});

test('HTTP: recolector autenticado crea solo observaciones privadas',async t=>{
  const {MemoryStore}=await import('../src/store.mjs');
  const {makeServer}=await import('../src/server.mjs');
  const store=new MemoryStore();
  await store.change('fixture',null,s=>{s.providers=s.providers.filter(x=>!/tecno\W*streaming/i.test(x.name));s.providers.push({id:'test-web',name:'Tecno Streaming'});});
  const before=await store.read();
  const server=makeServer(store,{origin:'http://127.0.0.1',secret:'fixture-server-secret-12345678908',password:'fixture-server-password',webBotTecno:true,webBotJwksFetch:async()=>new Response(JSON.stringify({keys:[publicKey]}),{status:200})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const at=Math.floor(Date.now()/1000), endpoint='http://127.0.0.1:'+server.address().port+'/api/internal/browser-catalog';
  const claims={iat:at-5,nbf:at-5,exp:at+290};
  const ok=jwt({...claims,...browserClaims,aud:'https://jacare-db.onrender.com/api/internal/browser-catalog'});
  const body={source:'tecno',checkedAt:new Date().toISOString(),status:'success',rows:[{variant:'Ejemplo',seller:'Vendedor',price:'1.65',priceSymbol:'$',stock:14,availability:'available',delivery:'Autoentrega'}]};
  const post=(authorization,payload=body)=>fetch(endpoint,{method:'POST',headers:{authorization,'content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await post(jwt(claims))).status,401);
  assert.equal((await post(ok,{...body,source:'otro'})).status,400);
  assert.deepEqual(await (await post(ok)).json(),{ok:true,count:1});
  assert.deepEqual(await (await post(ok)).json(),{ok:true,duplicate:true,count:1});
  const after=await store.read();
  assert.equal(after.providers.find(x=>x.id==='test-web').browserCatalog.rows[0].price,'1.65');
  for(const k of ['offers','shop','wallets','operations'])assert.deepEqual(after[k],before[k]);
});

test('solo las ejecuciones manuales autenticadas pueden declarar el modo a demanda',async()=>{
  const t=setup({returnEvent:true,token:'Y'.repeat(32)});
  assert.equal(await t.auth(jwt()),'schedule');
  assert.equal(await t.auth(jwt({event_name:'workflow_dispatch'})),'workflow_dispatch');
  assert.equal(await t.auth(jwt({event_name:'workflow_dispatch'},other.privateKey)),false);
  assert.equal(await t.auth('Bearer '+'Y'.repeat(32)),'token');
});
