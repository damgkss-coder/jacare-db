import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {MemoryStore} from '../src/store.mjs';
import {report} from '../src/analytics.mjs';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/gm,'');
async function financeUi(){
  const {document,window}=parseHTML(html);
  const state={...await new MemoryStore().read(),me:{id:'admin',role:'admin',name:'Piero'}};
  const totals=report(state,[]);totals.finance.projectedExpansionBOB='137.85';totals.finance.projectedSalaryBOB='198.71';
  const context=vm.createContext({document,window,console,Intl,Date,URL,AbortSignal,crypto,FormData,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,
    sessionStorage:{getItem:()=>null},fetch:async(url)=>url.endsWith('/binance')?({ok:true,status:200,json:async()=>({rate:'11.98',checkedAt:new Date().toISOString(),stale:false})}):({ok:false,status:401,json:async()=>({error:'Inicia sesión'})}),fixture:state,totals});
  const modal=document.querySelector('#modal');modal.showModal=()=>modal.open=true;modal.close=()=>modal.open=false;
  Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,
    get(){return [...this.options].find(o=>o.hasAttribute('selected'))?.value??this.options[0]?.value??'';},
    set(v){for(const o of this.options){if(o.value===String(v))o.setAttribute('selected','');else o.removeAttribute('selected');}}});
  // Disable only automatic first boot; initial state here is a controlled simulated admin session.
  vm.runInContext(source.replace("Promise.resolve().then(()=>otherAccountPage()?login():reload()).catch(err=>{login();if(!err.message.includes('Inicia sesión'))$('#login-error').textContent=err.message;});",''),context);
  vm.runInContext(`state=fixture;summary=totals;page='finance';financeBudget={budget:{
    salary:{allocatedBs:198.71,withdrawnBs:61,availableBs:137.71},
    expansion:{allocatedBs:137.85,withdrawnBs:27.60,availableBs:110.25},
    guarantees:{allocatedBs:91.9,withdrawnBs:0,availableBs:91.9},
    marketing:{allocatedBs:45.95,withdrawnBs:50,availableBs:-4.05}},
    salaryCashAvailableBs:92.30,
    history:[{date:'2026-12-17',kind:'sale',product:'Netflix',variant:'Perfil',grossBs:40,costBs:30,profitBs:10,contributions:{salary:4,expansion:3,guarantees:2,marketing:1}}],
    withdrawals:[{id:'new',category:'expansion',amountBs:187.68,date:'2026-12-20',purpose:'Alta de panel',source:'linked',walletName:'Binance',walletAmount:'16.000000',walletCurrency:'USDT'},{id:'proof',category:'salary',amountBs:25,date:'2026-12-16',purpose:'Motivo <demo>',source:'budget'},{id:'yango',category:'salary',amountBs:7,date:'2026-12-18',purpose:'Yango Moto',source:'linked',walletName:'Banca Móvil',walletAmount:'7',walletCurrency:'BOB'}]};render()`,context);
  return {document,context};
}
test('Asesoría: solo saldo disponible por rubro e historial del rubro opcional',async()=>{
  const {document,context}=await financeUi();
  const root=document.querySelector('#finance-budget-content');
  assert.equal(root.querySelector('[data-budget-total]').textContent,'335,81 Bs');
  const salary=root.querySelector('[data-budget-available="salary"]');
  assert.equal(salary.textContent,'137,71 Bs');
  assert.doesNotMatch(salary.closest('.card').textContent,/198,71|61,00|Asignado|Gastado/);
  assert.doesNotMatch(salary.closest('.card').textContent,/92,30/);
  assert.match(root.textContent,/Referencia prudente de sueldo confirmado: 92,30 Bs/);
  assert.doesNotMatch([...document.querySelectorAll('main .value')].map(e=>e.textContent).join(' '),/198,71/);
  assert.ok(document.querySelector('#budget-history-salary').hasAttribute('hidden'));
  document.querySelector('#budget-history-button-salary').click();
  assert.equal(document.querySelector('#budget-history-button-salary').getAttribute('aria-expanded'),'true');
  assert.match(document.querySelector('#budget-history-salary').textContent,/Netflix · Perfil.*Venta 40,00 Bs · Costo 30,00 Bs · Ganancia \+10,00 Bs.*\+4,00 Bs/s);
  assert.match(document.querySelector('#budget-history-salary').textContent,/Yango Moto.*−7,00 Bs/s);
  document.querySelector('#budget-history-button-expansion').click();
  assert.match(root.textContent,/Marketing previsto.*-4,05 Bs/s);
  assert.equal(root.querySelector('[data-budget-available=expansion]').textContent,'110,25 Bs');
  assert.doesNotMatch(document.querySelector('main').textContent,/198,71|137,85|61,00|Referencias de ganancia y sueldo|Costo real y tasa comercial|Ganancia bruta|para repartir/i);
  assert.match(document.querySelector('main').textContent,/Cobros.*Costo de lo vendido.*Capital prestado/s);
  assert.equal(root.querySelectorAll('[data-action="budget-new"]').length,4);
  assert.equal(root.querySelector('demo'),null);
  assert.match(root.textContent,/Motivo <demo>/);
  assert.match(root.textContent,/Nota histórica · no descontó saldo/);
  assert.match(root.textContent,/Alta de panel.*Binance · 16 USDT.*−187,68 Bs/s);
  vm.runInContext("budgetForm('salary')",context);
  const form=document.querySelector('#finance-budget-form');
  assert.equal(form.dataset.category,'salary');
  for(const name of ['date','amountBs','purpose'])assert.ok(form.querySelector('[name="'+name+'"]'));
  assert.equal(form.querySelector('[name="budgetWallet"]').value,'');
  assert.match(form.textContent,/aunque el sueldo confirmado sea menor/);
  assert.ok(form.querySelector('[name="budgetWallet"] [value="bank"]'));
  assert.ok(form.querySelector('[name="budgetWallet"] [value="binance"]'));
});

test('Comprar USDT separa banca móvil y Binance, y calcula la tasa de lo pagado',async()=>{
  const {document,context}=await financeUi();
  vm.runInContext(`state.wallets=[{id:'bank',name:'Banco',currency:'BOB'},{id:'binance',name:'Binance',currency:'USDT'},{id:'tecno',name:'Tecno',currency:'USDT',providerId:'tech'}];moneyForm('transfer','','buy_usdt')`,context);
  const form=document.querySelector('#money-form');
  assert.equal(form.dataset.intent,'buy_usdt');
  assert.equal(form.querySelector('[name="destinationId"]').value,'binance');
  assert.equal(form.querySelector('[name="sourceId"]').value,'bank');
  form.querySelector('[name="sent"]').value='357';
  form.querySelector('[name="received"]').value='30';
  vm.runInContext('moneyHelp()',context);
  assert.match(form.querySelector('#money-help').textContent,/11,90 Bs\/USDT/);
  assert.match(form.querySelector('#money-help').textContent,/tasa comercial no cambia/);
});

test('Recarga sale de Binance, informa la comisión incluida y no toca manual al llegar la referencia',async()=>{
  const {document,context}=await financeUi();
  vm.runInContext(`state.providers=[{id:'tech',name:'Tecno',paymentMode:'prepago',walletId:'tecno',chargePolicy:{mode:'prepaid',currency:'USDT'}},{id:'bol',name:'1Bolivias',chargePolicy:{mode:'direct',currency:'BOB'}}];
    state.wallets=[{id:'bank',name:'Banco',currency:'BOB'},{id:'binance',name:'Binance',currency:'USDT'},{id:'tecno',name:'Tecno',currency:'USDT',providerId:'tech'},
     {id:'bol-funds',name:'Saldo anterior',currency:'BOB',providerId:'bol'}];moneyForm('transfer','tecno','provider_recharge')`,context);
  const form=document.querySelector('#money-form');
  assert.equal(form.dataset.intent,'provider_recharge');
  assert.equal(form.querySelector('[name="sourceId"]').value,'binance');
  assert.equal(form.querySelector('[name="destinationId"]').value,'tecno');
  assert.equal(form.querySelector('[name="fee"]'),null);
  form.querySelector('[name="sent"]').value='30';
  form.querySelector('[name="received"]').value='28.5';
  form.querySelector('[name="rate"]').value='12.69';
  vm.runInContext("binanceQuote={rate:'11.98',checkedAt:new Date().toISOString(),stale:false};renderMoneyQuote();moneyHelp()",context);
  assert.match(form.querySelector('#money-help').textContent,/1,50 USDT \(5,00%\)/);
  assert.match(form.querySelector('#money-quote').textContent,/11,98 Bs\/USDT/);
  assert.equal(form.querySelector('[name="rate"]').value,'12.69');
  assert.equal(form.querySelector('[data-action="money-quote-use"]').disabled,false);
  vm.runInContext('binanceQuote.stale=true;renderMoneyQuote()',context);
  assert.equal(form.querySelector('[data-action="money-quote-use"]').disabled,true);
  vm.runInContext("modal.close();$('#modal-body').innerHTML='';moneyForm('transfer','bol-funds','provider_recharge')",context);
  assert.equal(document.querySelector('#money-form'),null);
  assert.match(document.querySelector('#toast').textContent,/no se recarga/);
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

test('Reinversión muestra salida de Binance y referencia en Bs sin escoger una cuenta por defecto',async()=>{
  const {document,context}=await financeUi();
  vm.runInContext(`state.wallets=[{id:'bank',name:'Banco',currency:'BOB'},{id:'binance',name:'Binance',currency:'USDT'},
    {id:'tecno',name:'Tecno',currency:'USDT',providerId:'tech'}];budgetForm('expansion')`,context);
  const form=document.querySelector('#finance-budget-form');
  const payFrom=form.querySelector('[name="budgetWallet"]');
  const native=form.querySelector('[name="walletAmount"]');
  assert.equal(payFrom.value,'');
  assert.ok(payFrom.hasAttribute('required'));
  assert.ok(payFrom.querySelector('[value=""]').hasAttribute('disabled'));
  assert.match(form.querySelector('[data-budget-preview]').textContent,/No se guardará sin una cuenta/);
  assert.ok(native.disabled);
  assert.equal(payFrom.querySelector('[value="tecno"]'),null);
  payFrom.value='binance';native.value='16';form.querySelector('[name="amountBs"]').value='187.68';
  vm.runInContext('budgetPreview($("#finance-budget-form"))',context);
  assert.ok(native.required);
  assert.match(form.querySelector('[data-budget-preview]').textContent,/16 USDT de Binance · 187,68 Bs al presupuesto · 11,73 Bs\/USDT/);
  payFrom.value='bank';
  vm.runInContext('budgetPreview($("#finance-budget-form"))',context);
  assert.ok(native.disabled);
  assert.match(form.querySelector('[data-budget-preview]').textContent,/se descuenta de Banco y del rubro/);
  for(const category of ['salary','guarantees','marketing']){
    document.querySelector('#modal').close();
    vm.runInContext('budgetForm('+JSON.stringify(category)+')',context);
    const selector=document.querySelector('[name="budgetWallet"]');
    assert.equal(selector.value,'');
    assert.ok(selector.hasAttribute('required'));
    assert.ok(selector.querySelector('[value=""]').hasAttribute('disabled'));
    assert.equal(selector.querySelectorAll('option').length,3,'La lista de billeteras no incluye proveedores');
    for(const id of ['bank','binance'])assert.ok(selector.querySelector('[value='+id+']'));
  }
});

test('Referencias de revendedores se despliegan sin cambiar el saldo del plan',async()=>{
 const {document,context}=await financeUi();
 vm.runInContext("financeBudget.resellerReferences=[{date:'2026-12-18',product:'Acceso <demo>',variant:'Perfil',reseller:'Reseller ficticio',grossBs:30,costBs:26,marginBs:4},{date:'2026-12-19',product:'Pendiente demo',reseller:'Reseller ficticio',grossBs:null,costBs:20,marginBs:null}];render()",context);
 assert.ok(document.querySelector('#budget-history-resellers').hasAttribute('hidden'));
 assert.equal(document.querySelector('[data-budget-available=salary]').textContent,'137,71 Bs');
 document.querySelector('#budget-history-button-resellers').click();
 const section=document.querySelector('#budget-history-resellers');
 assert.equal(section.hasAttribute('hidden'),false);
 assert.match(section.textContent,/solo referencia.*No cambian el presupuesto.*Acceso <demo> · Perfil.*30,00 Bs.*26,00 Bs.*\+4,00 Bs/s);
 assert.match(section.textContent,/Pendiente demo.*Pendiente.*20,00 Bs.*Pendiente/s);
 assert.equal(section.querySelector('demo'),null);
 assert.equal(document.querySelector('[data-budget-available=salary]').textContent,'137,71 Bs');
});


test('Resumen y Asesoría usan el disponible acumulado y nunca la asignación bruta como saldo',async()=>{
 const {document,context}=await financeUi();
 vm.runInContext("page='overview';render()",context);
 assert.equal(document.querySelector('#overview-finance-budget [data-budget-total]').textContent,'335,81 Bs');
 assert.equal(document.querySelector('#overview-finance-budget [data-budget-available=salary]').textContent,'137,71 Bs');
 assert.doesNotMatch(document.querySelector('#overview-finance-budget').textContent,/198,71|61,00|Asignado|Gastado/);
 assert.doesNotMatch([...document.querySelectorAll('main .value')].map(e=>e.textContent).join('|'),/198,71/);
 vm.runInContext("financeBudget=null;renderFinanceBudget()",context);
 assert.equal(document.querySelector('#overview-finance-budget [data-budget-total]').textContent,'—');
 assert.match(document.querySelector('#overview-finance-budget').textContent,/Pendiente de consultar/);
 assert.equal(vm.runInContext(`budgetTotal({
   salary:{availableBs:'0.10'},expansion:{availableBs:'0.20'},guarantees:{availableBs:'-0.01'},marketing:{availableBs:'0.00'}
 })`,context),29n);
 assert.equal(vm.runInContext("budgetTotal({salary:{availableBs:137.71}})",context),null,'no se presenta un total parcial como definitivo');
});

test('En Asesoría Binance queda inmediatamente junto a Actualizar y no sustituye la tasa comercial',async()=>{
  const {document,context}=await financeUi();
  vm.runInContext("binanceQuote={rate:'11.90',checkedAt:new Date().toISOString(),stale:false};renderMarketRate()",context);
  const group=document.querySelector('.top-actions .refresh-group');
  const badge=group.querySelector('[data-market-rate="compact"]');
  assert.equal(badge.nextElementSibling.dataset.action,'refresh');
  assert.match(badge.textContent,/Binance P2P: 11,90 Bs\/USDT/);
  const commercial=document.querySelector('.top-actions .commercial-rate');
  assert.match(commercial.textContent,/13,00 Bs/);
  assert.equal(commercial.querySelector('[data-market-rate]'),null);
});


test('Gasto ya pagado: confirmación explícita, origen informativo y vista previa sin billetera',async()=>{
 const {document,context}=await financeUi();
 vm.runInContext("budgetForm('salary')",context);
 const form=document.querySelector('#finance-budget-form');
 const mode=form.querySelector('[name=budgetMode]'),wallet=form.querySelector('[name=budgetWallet]'),source=form.querySelector('[name=paymentSource]'),confirm=form.querySelector('[name=includedConfirmed]'),amount=form.querySelector('[name=walletAmount]'),ref=form.querySelector('[name=amountBs]');
 assert.equal(mode.value,'wallet');
 assert.equal(wallet.required,true);assert.equal(source.disabled,true);assert.equal(confirm.disabled,true);
 mode.value='already_paid';ref.value='114';vm.runInContext('budgetPreview($("#finance-budget-form"))',context);
 assert.equal(wallet.disabled,true);assert.equal(wallet.required,false);assert.equal(wallet.parentElement.hidden,true);
 assert.equal(amount.disabled,true);assert.equal(source.disabled,false);
 assert.equal(confirm.required,true);assert.equal(confirm.disabled,false);assert.match(confirm.parentElement.textContent,/No descontar otra vez/);
 assert.match(form.querySelector('[data-budget-preview]').textContent,/No se descuenta Banca Móvil, Binance ni el distribuidor.*23,71 Bs/s);
 mode.value='wallet';vm.runInContext('budgetPreview($("#finance-budget-form"))',context);
 assert.equal(wallet.disabled,false);assert.equal(wallet.required,true);assert.equal(confirm.disabled,true);
 vm.runInContext('modal.close();financeBudget.withdrawals.push({id:"included",category:"salary",amountBs:28.6,date:"2026-12-25",purpose:"Gasto personal de prueba",source:"included",paymentSource:"Proveedor <ficticio>"});render();',context);
 document.querySelector('#budget-history-button-salary').click();
 assert.match(document.querySelector('#budget-history-salary').textContent,/Gasto personal de prueba.*Gasto ya pagado · no descontó saldo · Proveedor <ficticio>.*−28,60 Bs/s);
 assert.equal(document.querySelector('#budget-history-salary ficticio'),null);
});
