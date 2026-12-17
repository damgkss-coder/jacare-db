import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {MemoryStore} from '../src/store.mjs';
import {report} from '../src/analytics.mjs';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/,'');
async function financeUi(){
  const {document,window}=parseHTML(html);
  const state={...await new MemoryStore().read(),me:{id:'admin',role:'admin',name:'Piero'}};
  const totals=report(state,[]);totals.finance.projectedExpansionBOB='137.85';
  const context=vm.createContext({document,window,console,Intl,Date,URL,AbortSignal,crypto,FormData,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,
    sessionStorage:{getItem:()=>null},fetch:async()=>({ok:false,status:401,json:async()=>({error:'Inicia sesión'})}),fixture:state,totals});
  const modal=document.querySelector('#modal');modal.showModal=()=>modal.open=true;modal.close=()=>modal.open=false;
  Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,
    get(){return [...this.options].find(o=>o.hasAttribute('selected'))?.value??this.options[0]?.value??'';},
    set(v){for(const o of this.options){if(o.value===String(v))o.setAttribute('selected','');else o.removeAttribute('selected');}}});
  // Disable only automatic first boot; initial state here is a controlled simulated admin session.
  vm.runInContext(source.replace("Promise.resolve().then(()=>otherAccountPage()?login():reload()).catch(err=>{login();if(!err.message.includes('Inicia sesión'))$('#login-error').textContent=err.message;});",''),context);
  vm.runInContext(`state=fixture;summary=totals;page='finance';financeBudget={budget:{
    salary:{allocatedBs:183.80,withdrawnBs:25,availableBs:158.80},
    guarantees:{allocatedBs:91.9,withdrawnBs:0,availableBs:91.9},
    marketing:{allocatedBs:45.95,withdrawnBs:50,availableBs:-4.05}},
    withdrawals:[{id:'proof',category:'salary',amountBs:25,date:'2026-12-16',purpose:'Motivo <demo>',source:'budget'}]};render()`,context);
  return {document,context};
}
test('Asesoría: retiro de Bs25 deja Bs158,80 del sueldo previsto, y expansión sigue reservada',async()=>{
  const {document,context}=await financeUi();
  const root=document.querySelector('#finance-budget-content');
  assert.match(root.textContent,/Sueldo previsto.*183,80 Bs.*25,00 Bs.*158,80 Bs/s);
  assert.match(root.textContent,/Marketing previsto.*-4,05 Bs/s);
  assert.match(root.textContent,/Expansión prevista.*137,85 Bs.*Reserva para reinversión/s);
  assert.equal(root.querySelectorAll('[data-action="budget-new"]').length,3);
  assert.equal(root.querySelector('demo'),null);
  assert.match(root.textContent,/Motivo <demo>/);
  vm.runInContext("budgetForm('salary')",context);
  const form=document.querySelector('#finance-budget-form');
  assert.equal(form.dataset.category,'salary');
  for(const name of ['date','amountBs','purpose'])assert.ok(form.querySelector('[name="'+name+'"]'));
  assert.equal(form.querySelector('[name="walletId"]'),null);
  assert.match(form.textContent,/No mueve dinero/);
});

test('Recargar abre la billetera real del proveedor y muestra costo efectivo incluyendo comisión',async()=>{
  const {document,context}=await financeUi();
  vm.runInContext(`state.wallets=[{id:'bank',name:'Banco',currency:'BOB'},{id:'tecno',name:'Tecno',currency:'USDT',providerId:'tech'}];moneyForm('transfer','tecno')`,context);
  const form=document.querySelector('#money-form');
  assert.equal(form.dataset.type,'transfer');
  assert.equal(form.querySelector('[name="destinationId"]').value,'tecno');
  form.querySelector('[name="sourceId"]').value='bank';
  form.querySelector('[name="sent"]').value='357';
  form.querySelector('[name="received"]').value='30';
  form.querySelector('[name="fee"]').value='6';
  vm.runInContext('moneyHelp()',context);
  assert.match(form.querySelector('#money-help').textContent,/12,10 Bs\/USDT/);
  assert.match(form.querySelector('#money-help').textContent,/tasa comercial no cambia/);
});

test('Historial separa costo confirmado de recarga BOB de transferencia entre USDT',async()=>{
  const {context}=await financeUi();
  const result=vm.runInContext(`state.wallets=[{id:'tecno',name:'Tecno',currency:'USDT',providerId:'t'},{id:'sky',name:'Sky',currency:'USDT',providerId:'s'}];
    state.operations=[
      {id:'t1',type:'transfer',date:'2026-12-16',entries:[{walletId:'bank',currency:'BOB',delta:'-363'},{walletId:'tecno',currency:'USDT',delta:'30'}]},
      {id:'t2',type:'transfer',date:'2026-12-16',entries:[{walletId:'binance',currency:'USDT',delta:'-4'},{walletId:'sky',currency:'USDT',delta:'4'}]},
      {id:'t3',type:'transfer',date:'2026-12-16',entries:[{walletId:'bank',currency:'BOB',delta:'-20'},{walletId:'sky',currency:'USDT',delta:'2'}]},
      {id:'r3',type:'reversal',reverses:'t3'}];supplierRechargeHistory()`,context);
  assert.match(result,/Tecno<\/td><td>30,00 USDT<\/td><td>363,00 Bs<\/td><td>12,10 Bs\/USDT/);
  assert.match(result,/Sky<\/td><td>4,00 USDT<\/td><td>4,00 USDT<\/td><td>—/);
  assert.doesNotMatch(result,/10,00 Bs\/USDT/);
});
