import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {MemoryStore} from '../src/store.mjs';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/,'');
const record={id:crypto.randomUUID(),resellerId:'s1',resellerName:'Patrick',product:'Spotify <b>demo</b>',date:'2026-12-16',wholesaleBs:27,retailBs:40,supplierCostBs:25,resellerMarginBs:13,adminMarginBs:2,status:'reported'};
async function adminUi(){
  const {document,window}=parseHTML(html);
  const state={...await new MemoryStore().read(),me:{id:'admin',name:'Piero',role:'admin'}};
  const dialog=document.querySelector('#modal');dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
  const context=vm.createContext({document,window,console,Intl,Date,URL,AbortSignal,crypto,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,sessionStorage:{getItem:()=>null},fetch:async()=>({ok:true,json:async()=>({})}),stateFixture:state,record});
  vm.runInContext(source,context);
  vm.runInContext("state=stateFixture;page='sales';salesView='assigned';resellerData={sales:[record],resellers:[{id:'s1',displayName:'Patrick'}],eligibleAccounts:[{id:'account-1',product:'Spotify',label:'Spotify · PERFIL-1',supplierCostBs:25}]};render()",context);
  return {document,context};
}
test('Reventa muestra los dos márgenes a Central, pero el costo y margen de Central no se renderizan para el vendedor',async()=>{
  const {document,context}=await adminUi(),content=()=>document.querySelector('#reseller-rows').textContent;
  assert.match(content(),/Costo proveedor.*Margen de Central/s);
  assert.match(content(),/25,00 Bs.*2,00 Bs/s);
  assert.match(content(),/13,00 Bs/);
  assert.equal(document.querySelector('.wide b b'),null,'escape del nombre del producto');
  assert.ok(document.querySelector('[data-action="reseller-confirm"]'));
  vm.runInContext('resellerForm()',context);
  assert.equal(document.querySelector('[name="supplierCostBs"]'),null);
  assert.ok(document.querySelector('[name="accountId"] option[value="account-1"]'));
  vm.runInContext("resellerForm('account-1')",context);
  assert.equal(document.querySelector('[name="accountId"] option[selected]').value,'account-1');
  assert.ok(document.querySelector('[name="wholesaleBs"]').hasAttribute("required"));
  assert.match(document.querySelector('nav').textContent,/Ventas/);
  assert.doesNotMatch(document.querySelector('nav').textContent,/Reventa/);
  assert.match(document.querySelector('[data-action="sales-view"][data-id="assigned"]').textContent,/Ventas de revendedores/);
  assert.ok(document.querySelector('[name="resellerId"] option[value="s1"]'));
  vm.runInContext("modal.close();$('#modal-body').innerHTML='';state.me={id:'s1',role:'seller',name:'Patrick'};render()",context);
  assert.doesNotMatch(content(),/Costo proveedor|Margen de Central|25,00 Bs|\b2,00 Bs/);
  assert.match(content(),/Precio adquirido.*Precio vendido/s);
  assert.match(content(),/Mi margen.*13,00 Bs/s);
  assert.equal(document.querySelector('[data-action="reseller-confirm"]'),null);
  vm.runInContext('resellerForm()',context);
  assert.equal(document.querySelector('[name="supplierCostBs"]'),null);
  assert.equal(document.querySelector('[name="resellerId"]'),null);
  assert.equal(document.querySelector('[data-action="reseller-new"]'),null);
  assert.match(document.querySelector('[data-action="sales-view"][data-id="assigned"]').textContent,/Cuentas asignadas/);
  vm.runInContext("record.status='assigned';record.retailBs=null;record.resellerMarginBs=null;renderResellerRows();resellerUpdateForm(record.id,false)",context);
  assert.ok(document.querySelector('#reseller-price-form [name="date"]'));
});
