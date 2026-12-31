import test from 'node:test';
import assert from 'node:assert/strict';
import {validToken,newToken,snapshot} from '../src/vaultflow-link.mjs';
test('token is random and scoped verification rejects rotation or malformed',()=>{
 const a=newToken(),b=newToken();assert.equal(validToken(a.token,a.hash),true);assert.equal(validToken(a.token,b.hash),false);assert.equal(validToken('bad',a.hash),false);
});
test('capital aggregate includes actual active BOB and USDT balances once, excludes archived and no record secrets',()=>{
 const state={settings:{rate:'13'},wallets:[{id:'a',currency:'BOB',balance:'118.4'},{id:'b',currency:'USDT',balance:'10',providerId:'p'},{id:'old',currency:'USDT',balance:'999',archived:true}],loans:[],inventory:[],accounts:[{password:'never'}]};
 const s=snapshot(state,[],{rate:'11.84',stale:false});assert.equal(s.bookCapitalUSDT,'20.000000');assert.equal(s.rateSource,'Binance P2P');assert.equal(JSON.stringify(s).includes('never'),false);
});

import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';
import http from 'node:http';
test('authenticated activation and read-only stream; no wallet changes, anonymous and mutation denied',async()=>{
 const reserve=http.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const origin='http://127.0.0.1:'+port,store=new MemoryStore(),pass='admin-ficticio-vaultflow-12345';
 const app=makeServer(store,{origin,password:pass,secret:'secret-vaultflow-ficticio-largo-123456789',hqWorker:false,binanceFetch:async()=>({ok:true,json:async()=>({success:true,data:{price:'11.84',asset:'USDT',fiat:'BOB'}})})});
 await new Promise(r=>app.listen(port,'127.0.0.1',r));
 const controller=new AbortController();
 let cookie='';
 const post=async(path,body)=>fetch(origin+path,{method:'POST',headers:{Origin:origin,'X-Jacare-Request':'1','Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
 try{
  assert.equal((await fetch(origin+'/api/vaultflow/stream')).status,401);
  assert.equal((await post('/api/finance-recovery/activate',{})).status,401);
  const login=await post('/api/login',{username:'admin',password:pass});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
  const before=(await store.read()).wallets;
  const activation=await post('/api/finance-recovery/activate',{});assert.equal(activation.status,200);const policy=(await activation.json()).from;
  const second=await post('/api/finance-recovery/activate',{});assert.equal((await second.json()).from,policy);
  const pair=await post('/api/vaultflow/link',{});assert.equal(pair.status,200);const {token}=await pair.json();
  const resp=await fetch(origin+'/api/vaultflow/stream',{headers:{Authorization:'Bearer '+token},signal:controller.signal});assert.equal(resp.status,200);
  const reader=resp.body.getReader(),chunk=await reader.read();const event=new TextDecoder().decode(chunk.value).split('\n').find(l=>l.startsWith('data: '));
  const snap=JSON.parse(event.slice(6));assert.equal(snap.schema,'jacare.vaultflow.snapshot');assert.equal(snap.recoveryFrom,policy);
  assert.equal('wallets' in snap,false);assert.equal('accounts' in snap,false);
  controller.abort();
  assert.equal((await fetch(origin+'/api/vaultflow/stream',{method:'POST',headers:{Authorization:'Bearer '+token}})).status,405);
  assert.equal((await post('/api/vaultflow/link',{revoke:true})).status,200);
  assert.equal((await fetch(origin+'/api/vaultflow/stream',{headers:{Authorization:'Bearer '+token}})).status,401);
  assert.deepEqual((await store.read()).wallets,before);
 }finally{controller.abort();app.closeAllConnections?.();await new Promise(r=>app.close(r));}
});
import {PGlite} from '@electric-sql/pglite';
import {Store} from '../src/store.mjs';
test('PostgreSQL snapshot is projected without credentials or unrelated records',async()=>{
 const db=new PGlite();await db.waitReady;
 const query=async(sql,params)=>!params&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,params);
 const store=new Store({query,connect:async()=>({query,release(){}})});
 try{
  await store.init();const paired=newToken();
  await store.change('test-link',null,s=>{s.settings.vaultFlowLinkHash=paired.hash;s.financeRecoveryFrom='2026-12-27T00:28:36.000Z';});
  const rev=await store.vaultFlowRevision();assert.equal(rev.hash,paired.hash);
  const r=await store.readFinanceBudget({vaultFlow:true});assert.equal(String(r.state.revision),String(rev.revision));
  assert.equal(r.state.settings.vaultFlowLinkHash,paired.hash);
  assert.ok(Array.isArray(r.state.wallets));assert.ok(r.state.wallets.every(w=>Object.keys(w).every(k=>['currency','balance','basisUSDT','providerId','archived'].includes(k))));
  assert.equal(r.state.financeRecoveryFrom,'2026-12-27T00:28:36.000Z');
  const snap=snapshot(r.state,r.operations,{rate:'11.84',stale:false});assert.equal(snap.recoveryFrom,r.state.financeRecoveryFrom);
 }finally{await db.close();}
});

test('recovery excludes only the remaining projected salary; budget allocations are not additional assets',()=>{
 const date='2026-12-31T14:00:00.000Z';
 const state={settings:{rate:'13'},wallets:[{currency:'BOB',balance:'600'}],loans:[],inventory:[],financeRecoveryFrom:'2026-12-27T00:28:36.000Z'};
 const sale={id:'sale',type:'sale',date,recordedAt:date,rate:'13',costEvidence:'confirmed',costBOB:'50',incomeBOB:'150',profitBOB:'100'};
 const rate={rate:'12',stale:false};
 const initial=snapshot(state,[sale],rate);
 assert.equal(initial.bookCapitalUSDT,'50.000000');
 assert.equal(initial.budgetAvailableBOB.salary,'20.000000');
 assert.equal(initial.budgetAvailableBOB.expansion,'30.000000');
 assert.equal(initial.budgetAvailableBOB.guarantees,'20.000000');
 assert.equal(initial.budgetAvailableBOB.marketing,'10.000000');
 assert.equal(initial.budgetAvailableBOB.recovery,'20.000000');
 assert.equal(initial.salaryExcludedUSDT,'1.666667');
 assert.equal(initial.recoveryCapitalUSDT,'48.333333');
 const retire={id:'salary',type:'salary',date,recordedAt:date,salaryBOB:'12'};
 const after=snapshot({...state,wallets:[{currency:'BOB',balance:'588'}]},[sale,retire],rate);
 assert.equal(after.budgetAvailableBOB.salary,'8.000000');
 assert.equal(after.recoveryCapitalUSDT,initial.recoveryCapitalUSDT);
 const note={id:'note',category:'salary',amountCents:800,date:'2026-12-31',createdAt:date};
 assert.equal(snapshot({...state,wallets:[{currency:'BOB',balance:'588'}]},[sale,retire],rate,new Date(),[note]).salaryExcludedUSDT,'0.000000');
 const over=snapshot({...state,wallets:[{currency:'BOB',balance:'1'}]},[sale],rate);
 assert.equal(over.recoveryCapitalUSDT,'0.000000');
 assert.equal(over.salaryExcludedUSDT,over.bookCapitalUSDT);
 assert.ok(!JSON.stringify(initial).includes('costEvidence'));
});
