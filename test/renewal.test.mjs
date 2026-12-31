import test from 'node:test';
import assert from 'node:assert/strict';
import {applyOperation} from '../src/ledger.mjs';
import {saveAccount,unseal} from '../src/accounts.mjs';
import {syncSaleAccounts} from '../src/account-model.mjs';
import {validateBackup} from '../src/validation.mjs';
import {configure} from '../src/config.mjs';
import {seed,MemoryStore,Store,today} from '../src/store.mjs';
import {PGlite} from '@electric-sql/pglite';
import {report} from '../src/analytics.mjs';
const secret='fixture-only-key-00000000000000000000';
const admin={id:'admin',role:'admin'};
const date='2026-12-30',future='2027-01-30',later='2027-02-28';
const meta=(id,day=date)=>({id,idempotencyKey:id,date:day+'T12:00:00Z',businessDate:day,userId:'admin'});
const run=(s,c,id,day=date)=>applyOperation(s,{rate:'13',...c},meta(id,day));
const w=(s,id)=>s.wallets.find(w=>w.id===id);
function renewal(a,p,currency,extra={}){
 return {type:'sale',renewalAccountId:a.id,expectedExpiresAt:a.expiresAt,expectedUpdatedAt:a.updatedAt||'',expectedLastRenewalId:a.lastRenewalId||'',providerId:p.id,
 costCurrency:currency,cost:'2',received:'40',destinationId:'bank',expiresAt:future,confirmRenewal:true,...extra};
}
function fixture(mode,currency){
 let s={...structuredClone(seed),operations:[],accounts:[]};
 configure(s,'provider',{name: mode==='directo_bob'?'Proveedor prueba QR':currency==='PEN'?'Cygnus Streaming':'Proveedor prueba '+mode, paymentMode:mode,currency:currency==='PEN'?'USDT':currency,walletId:mode==='directo_binance'?'binance':undefined});
 let p=s.providers.at(-1);
 if(currency==='PEN'){
  const old=w(s,p.walletId); if(old.currency!=='PEN'){old.currency='PEN';old.basisUSDT='0.000000';}
 }
 const source=mode==='directo_bob'?'bank':p.walletId;
 if(currency==='PEN'){
  s=run(s,{type:'deposit',walletId:'binance',amount:'20',note:'Inicial'},'deposit-usdt').state;
  s=run(s,{type:'transfer',intent:'provider_recharge',sourceId:'binance',destinationId:source,sent:'10',received:'34'},'recharge').state;
 }else s=run(s,{type:'deposit',walletId:source,amount:'100',note:'Inicial'},'deposit').state;
 const sale=run(s,{type:'sale',providerId:p.id,cost:'2',costCurrency:currency,received:'40',destinationId:'bank',expiresAt:date,product:'Demo',serviceType:'Perfil',client:{name:'Persona ficticia',phone:'+59170000000'},renewability:'yes',...(mode==='directo_bob'?{directProviderPayment:true}:{})},'original','2026-11-30');
 s=sale.state;
 const a=s.accounts[0]; saveAccount(s,{id:a.id,product:a.product,providerId:p.id,clientName:a.client.name,phone:a.client.phone,username:'fixture@example.test',password:'fixture-password',pin:'1234',accountType:'Perfil 4',purchasedAt:a.purchasedAt,expiresAt:a.expiresAt,cost:a.cost,currency:a.currency,rate:a.rate,renewability:'yes'},secret,admin);
 return {s,p,source};
}
for(const [mode,currency] of [['prepago','USDT'],['prepago','BOB'],['directo_binance','USDT'],['directo_bob','BOB'],['prepago','PEN']]){
 test('Renovación misma ficha, saldo y reversión: '+mode+' '+currency,()=>{
  const {s,p,source}=fixture(mode,currency),a=s.accounts[0],before=structuredClone(s),command=renewal(a,p,currency,mode==='directo_bob'?{directProviderPayment:true}:{});
  const r=run(s,command,'renew1'),next=r.state,updated=next.accounts[0];
  assert.equal(next.accounts.length,1);assert.equal(updated.id,a.id);assert.equal(updated.saleId,'original');assert.equal(updated.expiresAt,future);
  assert.equal(updated.username,a.username);assert.deepEqual(updated.sealed,a.sealed);assert.deepEqual(unseal(updated,secret),{password:'fixture-password',pin:'1234'});
  assert.equal(updated.lastRenewalId,'renew1');assert.equal(r.operation.renewalAccountId,a.id);
  assert.equal(Number(w(next,source).balance),Number(w(s,source).balance)-2+(source==='bank'?40:0));
  assert.equal(Number(w(next,'bank').balance),Number(w(s,'bank').balance)+40-(source==='bank'?2:0));
  assert.equal(Number(report(next,next.operations).saleCount),2);assert.equal(report(next,next.operations).renewalCount,1);
  assert.equal(run(next,command,'renew1').duplicate,true);
  assert.throws(()=>run(next,command,'different-key'),/cambió|renovada/);
  assert.throws(()=>run(next,{type:'reversal',targetId:'original',note:'Prueba'},'reverse-original'),/primero las renovaciones/);
  assert.equal(syncSaleAccounts(next,next.operations),0);
  assert.equal(next.accounts.length,1);assert.doesNotThrow(()=>validateBackup({format:'jacare-v4',state:next,operations:next.operations}));
  const second=run(next,renewal(updated,p,currency,{expiresAt:later,...(mode==='directo_bob'?{directProviderPayment:true}:{})}),'renew2');
  assert.throws(()=>run(second.state,{type:'reversal',targetId:'renew1',note:'Prueba'},'wrong-order'),/más reciente/);
  const undone2=run(second.state,{type:'reversal',targetId:'renew2',note:'Prueba'},'reverse2');
  assert.equal(undone2.state.accounts[0].lastRenewalId,'renew1');
  const undone=run(undone2.state,{type:'reversal',targetId:'renew1',note:'Prueba'},'reverse1');
  assert.deepEqual(undone.state.wallets,before.wallets);assert.equal(undone.state.accounts[0].expiresAt,date);assert.equal(undone.state.accounts[0].cancelled,undefined);
  assert.equal(undone.state.accounts[0].lastRenewalId,undefined);assert.deepEqual(undone.state.accounts[0].sealed,a.sealed);
  assert.doesNotThrow(()=>validateBackup({format:'jacare-v4',state:undone.state,operations:undone.state.operations}));assert.equal(report(undone.state,undone.state.operations).renewalCount,0);
  assert.deepEqual(s,before);
 });
}
test('Bloquea cuentas no renovables, fechas incorrectas, cargos duplicados y moneda equivocada',()=>{
 const {s,p}=fixture('prepago','USDT'),a=s.accounts[0],c=renewal(a,p,'USDT');
 for(const [over,error] of [[{confirmRenewal:false},/Confirma/],[{expiresAt:date},/posterior/],[{costCurrency:'BOB'},/moneda/],[{cost:'999999'},/Saldo insuficiente/],[{historical:true},/individual/],[{providerId:'gudfy'},/distribuidor/]]){
  assert.throws(()=>run(s,{...c,...over},'bad'),error);
 }
 a.renewability='no';assert.throws(()=>run(s,c,'unrenewable'),/no está registrada/);
 a.renewability='unknown';assert.equal(run(s,c,'confirm').state.accounts[0].renewability,'yes');
});
test('Persistencia transaccional y protección contra doble clic en PostgreSQL',async()=>{
 const db=new PGlite();await db.waitReady;
 const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const store=new Store({query,connect:async()=>({query,release(){}})});
 try{
   await store.init();await store.operation({type:'deposit',walletId:'binance',amount:'20',rate:'13',note:'Prueba'},'fund',admin);
   const day=today(),d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+30);
   const prior=await store.operation({type:'sale',providerId:'gudfy',destinationId:'bank',cost:'2',received:'40',rate:'13',product:'Demo',client:{name:'Demo'},expiresAt:day,renewability:'yes'},'original',admin);
   const before=await store.read(),a=before.accounts.find(a=>a.saleId===prior.id),p=before.providers.find(p=>p.id==='gudfy');
   const c={...renewal(a,p,'USDT',{expiresAt:d.toISOString().slice(0,10)}),rate:'13'};
   const r=await store.operation(c,'renewal',admin);
   assert.equal((await store.operation(c,'renewal',admin)).duplicate,true);
   await assert.rejects(()=>store.operation(c,'new-key',admin),/cambió|renovada/);
   const after=await store.read();assert.equal(after.accounts.length,before.accounts.length);
   assert.equal(after.accounts.find(x=>x.id===a.id).lastRenewalId,r.id);
   const backup=await store.backup();assert.doesNotThrow(()=>validateBackup(backup));
 }finally{await db.close();}
});
