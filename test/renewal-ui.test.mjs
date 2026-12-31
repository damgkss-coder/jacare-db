import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {accountMessage,whatsappLink} from '../public/account-messages.js';
import {comboCents,comboTotals} from '../public/combo-plan.js';
import {MemoryStore,today} from '../src/store.mjs';
import {report} from '../src/analytics.mjs';

test('Central móvil: abrir Renovar, conservar cliente, precargar costo/precio y guardar nueva vigencia',async()=>{
 const {window,document}=parseHTML(fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8'));
 window.location={pathname:'/mobile',search:''};window.scrollTo=()=>{};
 const dialog=document.querySelector('#modal');dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
 const store=new MemoryStore();const day=today(),old=new Date(day+'T12:00:00Z');old.setUTCDate(old.getUTCDate()-30);
 await store.operation({type:'deposit',walletId:'binance',amount:'20',rate:'13',note:'Prueba'},'fund',{id:'admin'});
 // Historical original preserves wallet and is renewable.
 await store.operation({type:'sale',historical:true,saleDate:old.toISOString().slice(0,10),providerId:'gudfy',destinationId:'bank',cost:'2',costCurrency:'USDT',received:'40',rate:'13',product:'Demo renovable',client:{name:'Demo cliente',phone:'+59170000000'},expiresAt:day,renewability:'yes'},'original',{id:'admin'});
 const original=store.state.accounts[0],id=original.id,recorded=[];
 class FixtureFormData{constructor(form){return [...form.querySelectorAll('textarea,input,select')].filter(el=>el.type!=='checkbox'||el.checked).map(el=>[el.name,el.tagName==='SELECT'?(el.querySelector('option[selected]')||el.querySelector('option')).value:el.type==='checkbox'?'on':el.value]);}}
 const storage=new Map();
 const context=vm.createContext({document,window,accountMessage,whatsappLink,comboCents,comboTotals,console,Intl,Date,URL,AbortSignal,crypto:globalThis.crypto,FormData:FixtureFormData,setTimeout,clearTimeout,setInterval:()=>0,sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},fetch:async(url,opts)=>{
  if(url==='/api/operation'){const b=JSON.parse(opts.body);recorded.push(b.command);try{return {ok:true,json:async()=>await store.operation(b.command,b.key,{id:'admin'})}}catch(e){return {ok:false,json:async()=>({error:e.message})}}}
  const data=await store.read();return {ok:true,json:async()=>url.includes('/report')?report(data,data.operations):data};
 }});
 vm.runInContext(fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/gm,'')+';globalThis.ready=reload();',context);
 await context.ready;
 vm.runInContext("page='accounts';render()",context);
 const button=document.querySelector('[data-action="account-renew"]');assert.ok(button);
 button.dispatchEvent(new window.Event('click',{bubbles:true}));
 const form=document.querySelector('#renewal-form');assert.ok(form);assert.match(form.textContent,/Demo cliente/);
 assert.equal(Number(form.querySelector('[name="cost"]').value),2);assert.equal(Number(form.querySelector('[name="received"]').value),40);
 const expiry=form.querySelector('[name="expiresAt"]').value;assert.ok(expiry>day);
 form.querySelector('[name="confirmRenewal"]').checked=true;
 form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
 for(let n=0;n<25&&store.state.accounts[0].expiresAt===day;n++)await new Promise(r=>setTimeout(r,10));
 assert.equal(recorded.length,1);assert.equal(recorded[0].renewalAccountId,id);assert.equal(store.state.accounts.length,1);assert.equal(store.state.accounts[0].expiresAt,expiry);
 assert.equal(store.state.wallets.find(w=>w.id==='binance').balance,'18.000000');
 assert.equal(store.state.wallets.find(w=>w.id==='bank').balance,'40.000000');
 await vm.runInContext("reload()",context);
 assert.equal(vm.runInContext("upcomingAccountRenewals().some(a=>a.id==="+JSON.stringify(id)+")",context),false);
 vm.runInContext("page='sales';render()",context);
 assert.match(document.querySelector('tbody').textContent,/Demo renovable · Renovación/);
});
