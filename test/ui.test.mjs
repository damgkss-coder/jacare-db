import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
import {parseHTML} from 'linkedom';import {MemoryStore} from '../src/store.mjs';import {report} from '../src/analytics.mjs';
test('DOM simulado: cinco vistas, catálogo, formularios, login y escape de datos',async()=>{
  const {window,document}=parseHTML(fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8'));
  const store=new MemoryStore(),state=await store.read(),r=report(state,[]);
  const dialog=document.querySelector('#modal');dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
  // LinkeDOM no implementa HTMLFormControlsCollection. El navegador sí.
  Object.defineProperty(window.HTMLElement.prototype,'elements',{get(){if(this.tagName!=='FORM')return undefined;return new Proxy({}, {get:(_,key)=>this.querySelector(`[name="${String(key)}"]`)});},configurable:true});
  const context=vm.createContext({document,window,console,Intl,Date,URL,AbortSignal,crypto:globalThis.crypto,FormData:globalThis.FormData,setTimeout,clearTimeout,sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},fetch:async url=>({ok:true,json:async()=>url.includes('/report')?r:state}),confirm:()=>false});
  vm.runInContext(fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8')+';globalThis.ready=reload();',context);
  await context.ready;
  for(const p of ['overview','sales','capital','providers','settings']){
    vm.runInContext(`page='${p}';render();`,context);assert.equal(document.querySelectorAll('nav button').length,5);assert.ok(document.querySelector('h1'));
    if(p==='providers')assert.equal(document.querySelectorAll('tbody tr').length,177);
  }
  for(const call of ['saleForm()','moneyForm("transfer")','moneyForm("deposit")','providerForm("tecno")','offerForm("seed-0")']){vm.runInContext(call,context);assert.equal(dialog.open,true);assert.ok(document.querySelector('#modal form'));assert.ok(document.querySelector('#modal button.primary'));}
  state.wallets[0].name='<img src=x onerror=alert(1)>';
  vm.runInContext('page="capital";render();',context);assert.equal(document.querySelectorAll('img').length,1);assert.ok(document.querySelector('main').textContent.includes('<img src=x'));
  vm.runInContext('login()',context);assert.equal(document.querySelector('input[name="password"]').type,'password');assert.equal(document.querySelector('#ai-toggle').hidden,true);
});
