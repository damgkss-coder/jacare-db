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
  const context=vm.createContext({document,window,console,Intl,Date,URL,AbortSignal,crypto,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,sessionStorage:{getItem:()=>null},fetch:async()=>({ok:true,json:async()=>({})}),stateFixture:state,record:structuredClone(record)});
  vm.runInContext(source,context);
  vm.runInContext("state=stateFixture;page='sales';salesView='assigned';resellerData={sales:[record],resellers:[{id:'s1',displayName:'Patrick'}],eligibleAccounts:[{id:'account-1',product:'Spotify',label:'Spotify · PERFIL-1',supplierCostBs:25}]};render()",context);
  return {document,context};
}
test('Reventa muestra los dos márgenes a Central, pero el costo y margen de Central no se renderizan para el vendedor',async()=>{
  const {document,context}=await adminUi(),content=()=>document.querySelector('#reseller-rows').textContent;
  assert.match(content(),/Mi costo.*ganancia bruta/s);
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
  assert.match(document.querySelector('[data-action="sales-view"][data-id="assigned"]').textContent,/Revendedores/);
  assert.ok(document.querySelector('[name="resellerId"] option[value="s1"]'));
  vm.runInContext("modal.close();$('#modal-body').innerHTML='';state.me={id:'s1',role:'seller',name:'Patrick'};render()",context);
  assert.doesNotMatch(content(),/Mi costo|Costo proveedor|Margen de Central|25,00 Bs|\b2,00 Bs/);
  assert.match(content(),/Costo del revendedor.*Precio cobrado/s);
  assert.match(content(),/Mi ganancia bruta.*13,00 Bs/s);
  assert.equal(document.querySelector('[data-action="reseller-confirm"]'),null);
  vm.runInContext('resellerForm()',context);
  assert.equal(document.querySelector('[name="supplierCostBs"]'),null);
  assert.equal(document.querySelector('[name="resellerId"]'),null);
  assert.equal(document.querySelector('[data-action="reseller-new"]'),null);
  assert.equal(document.querySelector('[data-action="sales-view"]'),null);
  assert.ok(document.querySelector('[data-action="seller-manual"]'));
  vm.runInContext("record.status='assigned';record.retailBs=null;record.resellerMarginBs=null;renderResellerRows();resellerUpdateForm(record.id,false)",context);
  assert.ok(document.querySelector('#reseller-price-form [name="date"]'));
});

test('Mis ventas usa formulario manual, conserva vencimiento editable y la asesoría usa solo el margen del vendedor',async()=>{
  const {document,context}=await adminUi();
  vm.runInContext(`state.me={id:'s1',role:'seller',name:'Patrick'};record.manual=true;record.clientName='Cliente de prueba';record.clientPhone='+59170000000';record.accountEmail='correo@example.test';record.hasPassword=true;record.expiresAt='2027-01-15';render();sellerManualForm()`,context);
  const form=document.querySelector('#seller-manual-form');
  assert.ok(form);
  for(const name of ['date','savedClient','clientName','phone','product','serviceType','wholesaleBs','retailBs','durationDays','expiresAt','accountEmail','accountPassword'])
    assert.ok(form.querySelector(`[name="${name}"]`),name);
  for(const name of ['historyMode','providerId','destinationId','quantity','walletId','offerId'])
    assert.equal(form.querySelector(`[name="${name}"]`),null,name);
  assert.equal(form.querySelector('[name="accountPassword"]').type,'password');
  assert.ok(form.querySelector('[name="savedClient"]').textContent.includes('Cliente de prueba'));
  form.querySelector('[name="date"]').value='2026-12-16';
  form.querySelector('[name="durationDays"]').value='30';
  form.querySelector('[name="expiresAt"]').value='2027-01-10';
  vm.runInContext('updateExpiryHint()',context);
  assert.equal(form.querySelector('[data-action="seller-expiry-use"]').dataset.due,'2027-01-15');
  assert.equal(form.querySelector('[name="expiresAt"]').value,'2027-01-10','una fecha manual no se reemplaza');
  vm.runInContext("modal.close();resellerDetail(record.id)",context);
  assert.equal(document.querySelector('#reseller-secret-value').value,'');
  assert.equal(document.querySelector('a[href="https://wa.me/59170000000"]').textContent,'Abrir WhatsApp');
  assert.doesNotMatch(document.querySelector('#modal-body').textContent,/Mi costo privado/);
  vm.runInContext("modal.close();page='finance';render()",context);
  const finance=document.querySelector('#reseller-finance-totals').textContent;
  assert.match(finance,/Cobrado a clientes40,00 Bs/);
  assert.match(finance,/Costo de las ventas27,00 Bs/);
  assert.match(finance,/Ganancia bruta13,00 Bs/);
});

test('Sin proveedores ni billeteras, todos los accesos de un vendedor abren Mis ventas manual',async()=>{
  const {document,context}=await adminUi();
  vm.runInContext(`state.me={id:'s1',role:'seller',name:'Patrick'};state.providers=[];state.wallets=[];
    page='sales';render();saleForm()`,context);
  assert.ok(document.querySelector('#seller-manual-form [name="product"]'));
  assert.equal(document.querySelector('#sale-form'),null);
  assert.doesNotMatch(document.querySelector('main').textContent,/Cuentas asignadas|Añade primero un distribuidor/);
  vm.runInContext(`modal.close();page='accounts';saleForm('old-button-batch',1)`,context);
  assert.equal(document.querySelector('main h1').textContent,'Mis ventas');
  assert.ok(document.querySelector('#seller-manual-form [name="wholesaleBs"]'));
  for(const name of ['providerId','historyMode','destinationId','inventoryId'])
    assert.equal(document.querySelector('#seller-manual-form [name="'+name+'"]'),null);
});
