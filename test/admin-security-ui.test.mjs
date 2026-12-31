import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {MemoryStore} from '../src/store.mjs';
import {report} from '../src/analytics.mjs';
import {accountMessage,whatsappLink} from '../public/account-messages.js';
import {comboCents,comboTotals} from '../public/combo-plan.js';

for(const path of ['/','/mobile'])test('Security setup is accessible in '+path+', and activation requires confirmation',async()=>{
 const {window,document}=parseHTML(fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8'));
 window.location={pathname:path,search:''};window.scrollTo=()=>{};
 const dialog=document.querySelector('#modal');dialog.showModal=()=>dialog.open=true;dialog.close=()=>{dialog.open=false;};
 const store=new MemoryStore(),state=await store.read(),summary=report(state,[]),calls=[],stored=new Map();
 state.me={id:'admin',role:'admin',name:'Fixture'};
 class FixtureFormData{constructor(form){return [...form.querySelectorAll('input,textarea,select')].filter(x=>x.name&&(x.type!=='checkbox'||x.checked)).map(x=>[x.name,x.type==='checkbox'?'on':x.value]);}}
 const ctx=vm.createContext({document,window,accountMessage,whatsappLink,comboCents,comboTotals,console,Intl,Date,URL,AbortSignal,crypto:globalThis.crypto,FormData:FixtureFormData,setTimeout,clearTimeout,setInterval:()=>0,sessionStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)},
 fetch:async(url,options)=>{
  if(url==='/api/security/admin-mfa'){
   if(options.method==='GET')return {ok:true,json:async()=>({enabled:false,recoveryRemaining:0})};
   const body=JSON.parse(options.body);calls.push(body);
   const out=body.action==='begin'?{id:'fixture-id',setupKey:'PRIVATE-FIXTURE-KEY',recoveryCodes:['RECOVERY-ONLY-FIXTURE'],expiresAt:Date.now()+600000}:{enabled:true,recoveryRemaining:8};
   return {ok:true,json:async()=>out};
  }
  return {ok:true,json:async()=>url.includes('/report')?summary:state};
 }});
 vm.runInContext(fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/gm,'')+';globalThis.ready=reload();',ctx);
 await ctx.ready;
 vm.runInContext("page='settings';render()",ctx);
 assert.ok(document.querySelector('[data-action=admin-mfa]'));
 await vm.runInContext('adminMfaModal()',ctx);
 let form=document.querySelector('#mfa-begin-form');assert.ok(form);form.querySelector('[name=password]').value='fake-password';form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
 await new Promise(r=>setImmediate(r));
 assert.equal(calls[0].action,'begin');
 form=document.querySelector('#mfa-enable-form');assert.ok(form);assert.ok(form.querySelector('[name=saved]').hasAttribute('required'));
 assert.match(document.querySelector('#modal-body').textContent,/RECOVERY-ONLY-FIXTURE/);
 form.querySelector('[name=password]').value='fake-password';form.querySelector('[name=code]').value='123456';form.querySelector('[name=saved]').checked=true;
 form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls[1],{action:'enable',id:'fixture-id',password:'fake-password',code:'123456',saved:true});
 assert.ok(document.querySelector('#login-form [name=secondFactor]'));
 assert.ok(![...stored.values()].some(v=>String(v).includes('PRIVATE-FIXTURE-KEY')||String(v).includes('RECOVERY-ONLY-FIXTURE')));
});
